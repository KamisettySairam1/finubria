from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.encryption import decrypt_text, encrypt_text
from apps.core.entitlements import has_feature_access
from apps.notifications.services import create_notification
from .broker import get_broker_status, get_chat_signal, publish_chat_event
from .models import ChatMessage, ChatThread


class ChatMessageSerializer(serializers.ModelSerializer):
    sender_username = serializers.CharField(source="sender.username", read_only=True)
    sender_display_id = serializers.CharField(source="sender.display_id", read_only=True)
    sender_display_name = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()
    body = serializers.CharField(max_length=2000, write_only=True, required=False, allow_blank=True)
    attachment_data = serializers.CharField(write_only=True, required=False, allow_blank=True)
    attachment_name = serializers.CharField(max_length=180, required=False, allow_blank=True)
    attachment_mime = serializers.CharField(max_length=80, required=False, allow_blank=True)
    attachment_size = serializers.IntegerField(required=False, default=0)
    has_attachment = serializers.SerializerMethodField()
    text = serializers.SerializerMethodField()

    class Meta:
        model = ChatMessage
        fields = [
            "id",
            "seq_id",
            "display_id",
            "thread",
            "sender_username",
            "sender_display_id",
            "sender_display_name",
            "is_mine",
            "body",
            "attachment_data",
            "attachment_name",
            "attachment_mime",
            "attachment_size",
            "has_attachment",
            "text",
            "created_at",
            "read_at",
        ]
        read_only_fields = [
            "id",
            "seq_id",
            "display_id",
            "thread",
            "sender_username",
            "sender_display_id",
            "sender_display_name",
            "is_mine",
            "has_attachment",
            "text",
            "created_at",
            "read_at",
        ]

    def get_sender_display_name(self, msg):
        return msg.sender.get_full_name() or msg.sender.get_username()

    def get_is_mine(self, msg):
        req = self.context.get("request")
        return bool(req and msg.sender_id == req.user.id)

    def get_has_attachment(self, msg):
        return bool(msg.attachment_data_encrypted)

    def get_text(self, msg):
        return decrypt_text(msg.body_encrypted) if msg.body_encrypted else ""

    def validate(self, attrs):
        body = (attrs.get("body") or "").strip()
        att_data = (attrs.get("attachment_data") or "").strip()
        att_mime = (attrs.get("attachment_mime") or "").strip().lower()
        if not body and not att_data:
            raise serializers.ValidationError("Message text or attachment is required.")
        if att_data:
            allowed = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain", "text/csv"}
            if att_mime not in allowed or not att_data.startswith("data:"):
                raise serializers.ValidationError({"attachment_data": "Unsupported file type."})
            if len(att_data) > 4_200_000:
                raise serializers.ValidationError({"attachment_data": "File is too large (max 3 MB)."})
        attrs["body"] = body
        attrs["attachment_data"] = att_data
        attrs["attachment_mime"] = att_mime
        return attrs

    def create(self, validated_data):
        plaintext = validated_data.pop("body", "")
        att_data = validated_data.pop("attachment_data", "")
        return ChatMessage.objects.create(
            body_encrypted=encrypt_text(plaintext) if plaintext else "",
            attachment_data_encrypted=encrypt_text(att_data) if att_data else "",
            **validated_data,
        )


class ChatThreadSerializer(serializers.ModelSerializer):
    partner_username = serializers.SerializerMethodField()
    partner_display_id = serializers.SerializerMethodField()
    partner_display_name = serializers.SerializerMethodField()
    last_message = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()

    class Meta:
        model = ChatThread
        fields = [
            "id",
            "seq_id",
            "display_id",
            "partner_username",
            "partner_display_id",
            "partner_display_name",
            "context_label",
            "last_message",
            "unread_count",
            "created_at",
            "updated_at",
        ]

    def _partner(self, thread):
        user = self.context["request"].user
        return thread.participant_two if thread.participant_one_id == user.id else thread.participant_one

    def get_partner_username(self, thread):
        return self._partner(thread).username

    def get_partner_display_id(self, thread):
        return self._partner(thread).display_id

    def get_partner_display_name(self, thread):
        partner = self._partner(thread)
        return partner.get_full_name() or partner.get_username()

    def get_last_message(self, thread):
        last = thread.messages.order_by("-created_at").first()
        if not last:
            return None
        return {
            "preview": (decrypt_text(last.body_encrypted)[:120] if last.body_encrypted else f"📎 {last.attachment_name or 'Attachment'}"),
            "sender_username": last.sender.username,
            "created_at": last.created_at,
        }

    def get_unread_count(self, thread):
        unread_map = self.context.get("unread_map")
        if unread_map is not None:
            return unread_map.get(thread.id, 0)
        user = self.context["request"].user
        return thread.messages.filter(read_at__isnull=True).exclude(sender=user).count()


class MessagingStatusView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(
            {
                "enabled": has_feature_access(request.user, "messaging"),
                "encryption": "fernet_at_rest",
                **get_broker_status(),
            }
        )


class ChatThreadListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        threads = list(
            ChatThread.objects.filter(
                Q(participant_one=request.user) | Q(participant_two=request.user)
            ).select_related("participant_one", "participant_two")
        )
        unread_map = dict(
            ChatMessage.objects.filter(
                thread__in=threads,
                read_at__isnull=True,
            )
            .exclude(sender=request.user)
            .values("thread_id")
            .annotate(c=Count("id"))
            .values_list("thread_id", "c")
        )
        return Response(
            ChatThreadSerializer(
                threads,
                many=True,
                context={"request": request, "unread_map": unread_map},
            ).data
        )

    @transaction.atomic
    def post(self, request):
        if not has_feature_access(request.user, "messaging"):
            return Response(
                {"detail": "Messaging is not included in your current plan."},
                status=status.HTTP_403_FORBIDDEN,
            )
        username = (request.data.get("recipient_username") or "").strip()
        context_label = (request.data.get("context_label") or "").strip()[:120]
        if not username:
            raise ValidationError({"recipient_username": "Enter a recipient username."})
        recipient = get_user_model().objects.filter(
            username__iexact=username,
            is_active=True,
            is_current=True,
            is_deleted=False,
        ).first()
        if recipient is None:
            raise ValidationError({"recipient_username": "Member not found."})
        if recipient.id == request.user.id:
            raise ValidationError({"recipient_username": "You cannot message yourself."})

        first, second = sorted([request.user, recipient], key=lambda u: u.id)
        thread, created = ChatThread.objects.get_or_create(
            participant_one=first,
            participant_two=second,
            defaults={"context_label": context_label},
        )
        if context_label and not thread.context_label:
            thread.context_label = context_label
            thread.save(update_fields=["context_label", "updated_at"])
        return Response(
            ChatThreadSerializer(thread, context={"request": request}).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ChatThreadMessagesView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _get_thread(self, request, thread_id):
        thread = get_object_or_404(
            ChatThread.objects.select_related("participant_one", "participant_two"),
            id=thread_id,
        )
        if request.user.id not in (thread.participant_one_id, thread.participant_two_id):
            raise PermissionDenied("You are not a participant in this thread.")
        return thread

    def get(self, request, thread_id):
        thread = self._get_thread(request, thread_id)
        thread.messages.filter(read_at__isnull=True).exclude(sender=request.user).update(
            read_at=timezone.now()
        )
        qs = thread.messages.select_related("sender").order_by("created_at")
        return Response(
            ChatMessageSerializer(qs, many=True, context={"request": request}).data
        )

    @transaction.atomic
    def post(self, request, thread_id):
        if not has_feature_access(request.user, "messaging"):
            return Response(
                {"detail": "Messaging is not included in your current plan."},
                status=status.HTTP_403_FORBIDDEN,
            )
        thread = self._get_thread(request, thread_id)
        serializer = ChatMessageSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        msg = serializer.save(thread=thread, sender=request.user)
        thread.updated_at = timezone.now()
        thread.save(update_fields=["updated_at"])

        other = (
            thread.participant_two
            if thread.participant_one_id == request.user.id
            else thread.participant_one
        )
        data = ChatMessageSerializer(msg, context={"request": request}).data
        publish_chat_event(
            str(thread.id),
            {"type": "new_message", "display_id": msg.display_id, "sender": request.user.username},
        )
        create_notification(
            other,
            kind="message",
            title=f"New message from {request.user.get_full_name() or request.user.username}",
            message=data["text"][:140],
            action_path="/messages",
            entity_type="chat_thread",
            entity_display_id=thread.display_id,
        )
        return Response(data, status=status.HTTP_201_CREATED)


class MemberLookupView(APIView):
    """Verifies whether a username exists and is active before opening a DM chat."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        username = (request.query_params.get("username") or "").strip().lstrip("@")
        if not username:
            return Response({"found": False, "detail": "Enter a username to verify."}, status=status.HTTP_400_BAD_REQUEST)
        user = get_user_model().objects.filter(
            username__iexact=username,
            is_active=True,
            is_deleted=False,
        ).first()
        if not user:
            return Response({"found": False, "detail": f"No active Finubria member found for '@{username}'."})
        if user.id == request.user.id:
            return Response({"found": False, "detail": "That is your own username."})
        first, second = sorted([request.user, user], key=lambda u: u.id)
        existing = ChatThread.objects.filter(participant_one=first, participant_two=second).first()
        return Response(
            {
                "found": True,
                "username": user.username,
                "display_name": (user.get_full_name() or user.username).strip(),
                "display_id": user.display_id,
                "avatar_url": user.avatar_url or "",
                "existing_thread_id": str(existing.id) if existing else None,
                "detail": f"Verified! @{user.username} is active on Finubria.",
            }
        )


class ChatThreadSignalView(APIView):
    """Lightweight real-time sync check backed by Redis when REDIS_URL is configured."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, thread_id):
        is_member = ChatThread.objects.filter(
            Q(participant_one_id=request.user.id) | Q(participant_two_id=request.user.id),
            id=thread_id,
        ).exists()
        if not is_member:
            raise PermissionDenied("You are not a participant in this thread.")

        redis_ver, redis_active = get_chat_signal(str(thread_id))
        if redis_active:
            return Response(
                {
                    "thread_id": str(thread_id),
                    "version": redis_ver,
                    "redis_active": True,
                }
            )
        thread = get_object_or_404(ChatThread.objects.only("id", "updated_at"), id=thread_id)
        return Response(
            {
                "thread_id": str(thread_id),
                "version": str(int(thread.updated_at.timestamp() * 1000)),
                "redis_active": False,
            }
        )


class ChatMessageAttachmentView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, thread_id, message_id):
        thread = get_object_or_404(ChatThread, id=thread_id)
        if request.user.id not in (thread.participant_one_id, thread.participant_two_id):
            raise PermissionDenied("You are not a participant in this thread.")
        msg = get_object_or_404(ChatMessage, id=message_id, thread=thread)
        if not msg.attachment_data_encrypted:
            return Response({"detail": "No attachment found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {
                "name": msg.attachment_name,
                "mime": msg.attachment_mime,
                "size": msg.attachment_size,
                "data_url": decrypt_text(msg.attachment_data_encrypted),
            }
        )
