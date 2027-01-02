from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, DecimalField, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import audit_snapshot
from apps.core.encryption import decrypt_text, encrypt_text
from apps.core.lifecycle import versioned_queryset
from apps.core.versioning import (
    clone_version_row,
    lock_editable_version,
    soft_delete_record,
    update_version,
)
from apps.notifications.services import create_notification
from .models import FinancialGroup, GroupAuditEvent, GroupContribution, GroupMember, GroupMessage
from .serializers import GroupContributionSerializer, GroupSerializer

ALLOWED_ATTACHMENT_MIMES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
    "text/csv",
}
MAX_ATTACHMENT_DATA_LEN = 4_200_000  # ~3 MB raw file as base64 data URL


class GroupViewSet(viewsets.ModelViewSet):
    serializer_class = GroupSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        user = self.request.user
        contribution_total = (
            GroupContribution.objects.filter(
                group_id=OuterRef("pk"),
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
            .values("group_id")
            .annotate(total=Sum("amount"))
            .values("total")
        )
        groups = FinancialGroup.objects.filter(
            Q(owner=user)
            | Q(
                members__user=user,
                members__is_active=True,
                members__is_current=True,
                members__is_deleted=False,
            )
        ).distinct().annotate(
            member_count=Count(
                "members",
                filter=Q(
                    members__is_active=True,
                    members__is_current=True,
                    members__is_deleted=False,
                ),
                distinct=True,
            ),
            total_contributed=Coalesce(
                Subquery(contribution_total, output_field=DecimalField(max_digits=14, decimal_places=2)),
                Value(Decimal("0.00")),
                output_field=DecimalField(max_digits=14, decimal_places=2),
            ),
        ).prefetch_related(
            Prefetch(
                "members",
                queryset=GroupMember.objects.filter(
                    is_active=True,
                    is_current=True,
                    is_deleted=False,
                ).order_by("joined_at", "pk"),
            )
        ).order_by("name", "pk")
        return versioned_queryset(groups, self.request.query_params, self.action)

    @transaction.atomic
    def perform_create(self, serializer):
        group = serializer.save()
        GroupAuditEvent.objects.create(
            user=self.request.user,
            group=group,
            action="created",
            new_state=audit_snapshot(self.get_serializer(group).data),
        )

    @transaction.atomic
    def perform_update(self, serializer):
        group = self.get_queryset().select_for_update().get(
            pk=serializer.instance.pk
        )
        if group.owner_id != self.request.user.id:
            raise PermissionDenied("Only the group owner can update this group.")
        serializer.instance = group
        previous_state = audit_snapshot(self.get_serializer(group).data)
        members = list(
            GroupMember.objects.select_for_update().filter(
                group=group,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
        )
        contributions = list(
            GroupContribution.objects.select_for_update().filter(
                group=group,
                member__is_active=True,
                member__is_current=True,
                member__is_deleted=False,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
        )
        previous, group, action = update_version(serializer)
        if action == "unchanged":
            return
        if action == "updated" and group.id != previous.id:
            member_versions = {}
            for member in members:
                member.is_current = False
                member.save(update_fields=["is_current"])
                new_member = clone_version_row(member, group=group)
                new_member.save(force_insert=True)
                member_versions[member.id] = new_member
            for contribution in contributions:
                new_member = member_versions.get(contribution.member_id)
                if new_member is None:
                    continue
                contribution.is_current = False
                contribution.save(update_fields=["is_current"])
                new_contribution = clone_version_row(
                    contribution,
                    group=group,
                    member=new_member,
                )
                new_contribution.save(force_insert=True)
        group = self.get_queryset().get(pk=group.pk)
        serializer.instance = group
        GroupAuditEvent.objects.create(
            user=self.request.user,
            group=group,
            action=action,
            previous_state=previous_state,
            new_state=audit_snapshot(self.get_serializer(group).data),
        )

    @transaction.atomic
    def perform_destroy(self, instance):
        if instance.owner_id != self.request.user.id:
            raise PermissionDenied("Only the group owner can remove this group.")
        previous_state = audit_snapshot(self.get_serializer(instance).data)
        instance = soft_delete_record(instance)
        GroupAuditEvent.objects.create(
            user=self.request.user,
            group=instance,
            action="deleted",
            previous_state=previous_state,
            new_state={"is_active": False, "is_current": False, "is_deleted": True},
        )


class GroupContributionViewSet(viewsets.ModelViewSet):
    serializer_class = GroupContributionSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        contributions = GroupContribution.objects.filter(
            group__members__user=self.request.user,
            group__members__is_active=True,
            group__members__is_current=True,
            group__members__is_deleted=False,
            group__is_active=True,
            group__is_current=True,
            group__is_deleted=False,
        ).select_related("group", "member").distinct()
        return versioned_queryset(
            contributions,
            self.request.query_params,
            self.action,
        )

    @transaction.atomic
    def perform_create(self, serializer):
        contribution = serializer.save(
            is_active=True,
            is_current=True,
            is_deleted=False,
        )
        GroupAuditEvent.objects.create(
            user=self.request.user,
            group=contribution.group,
            contribution=contribution,
            action="contribution_recorded",
            new_state=audit_snapshot(GroupContributionSerializer(contribution).data),
        )

    @transaction.atomic
    def perform_update(self, serializer):
        contribution = lock_editable_version(serializer.instance)
        self._check_contribution_access(contribution)
        previous_state = audit_snapshot(
            GroupContributionSerializer(contribution).data
        )
        previous, contribution, action = update_version(serializer)
        if action == "unchanged":
            return
        GroupAuditEvent.objects.create(
            user=self.request.user,
            group=contribution.group,
            contribution=contribution,
            action=f"contribution_{action}",
            previous_state=previous_state,
            new_state=audit_snapshot(GroupContributionSerializer(contribution).data),
        )

    @transaction.atomic
    def perform_destroy(self, instance):
        self._check_contribution_access(instance)
        previous_state = audit_snapshot(GroupContributionSerializer(instance).data)
        instance = soft_delete_record(instance)
        GroupAuditEvent.objects.create(
            user=self.request.user,
            group=instance.group,
            contribution=instance,
            action="contribution_deleted",
            previous_state=previous_state,
            new_state={"is_active": False, "is_current": False, "is_deleted": True},
        )

    def _check_contribution_access(self, contribution):
        if (
            contribution.member.user_id != self.request.user.id
            and contribution.group.owner_id != self.request.user.id
        ):
            raise PermissionDenied(
                "Only the contributor or group owner can update this contribution."
            )


def _ensure_group_member(group: FinancialGroup, user):
    is_owner = group.owner_id == user.id
    is_member = GroupMember.objects.filter(
        group=group,
        user=user,
        is_active=True,
        is_current=True,
        is_deleted=False,
    ).exists()
    if not (is_owner or is_member):
        raise PermissionDenied("You are not a member of this group.")


def _serialize_group_msg(msg: GroupMessage, current_user):
    return {
        "id": str(msg.id),
        "group_id": str(msg.group_id),
        "sender_username": msg.sender.username,
        "sender_display_name": (msg.sender.get_full_name() or msg.sender.username).strip(),
        "sender_avatar_url": msg.sender.avatar_url or "",
        "is_mine": msg.sender_id == current_user.id,
        "text": decrypt_text(msg.body_encrypted) if msg.body_encrypted else "",
        "has_attachment": bool(msg.attachment_data_encrypted),
        "attachment_name": msg.attachment_name,
        "attachment_mime": msg.attachment_mime,
        "attachment_size": msg.attachment_size,
        "created_at": msg.created_at.isoformat(),
    }


class GroupMessagesView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, group_id):
        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        msgs = GroupMessage.objects.filter(group=group).select_related("sender").order_by("created_at")[:200]
        return Response([_serialize_group_msg(m, request.user) for m in msgs])

    def post(self, request, group_id):
        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        text = (request.data.get("body") or request.data.get("text") or "").strip()[:3000]
        att_data = (request.data.get("attachment_data") or "").strip()
        att_mime = (request.data.get("attachment_mime") or "").strip().lower()
        att_name = (request.data.get("attachment_name") or "").strip()[:180]
        att_size = int(request.data.get("attachment_size") or 0) if str(request.data.get("attachment_size") or "").isdigit() else 0

        if not text and not att_data:
            return Response({"detail": "Write a message or attach a file."}, status=status.HTTP_400_BAD_REQUEST)
        if att_data:
            if att_mime not in ALLOWED_ATTACHMENT_MIMES or not att_data.startswith("data:"):
                return Response({"detail": "Unsupported file type. Upload JPEG, PNG, WebP, GIF, PDF, CSV, or TXT."}, status=status.HTTP_400_BAD_REQUEST)
            if len(att_data) > MAX_ATTACHMENT_DATA_LEN:
                return Response({"detail": "File is too large (max 3 MB)."}, status=status.HTTP_400_BAD_REQUEST)

        msg = GroupMessage.objects.create(
            group=group,
            sender=request.user,
            body_encrypted=encrypt_text(text) if text else "",
            attachment_name=att_name or ("attachment" if att_data else ""),
            attachment_mime=att_mime if att_data else "",
            attachment_size=att_size if att_data else 0,
            attachment_data_encrypted=encrypt_text(att_data) if att_data else "",
        )
        # Notify all other active members in the group
        preview = (text[:120] if text else f"Shared {att_name or 'a file'}")
        recipient_ids = set(
            GroupMember.objects.filter(
                group=group,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
            .exclude(user_id=request.user.id)
            .values_list("user_id", flat=True)
        )
        if group.owner_id != request.user.id:
            recipient_ids.add(group.owner_id)
        if recipient_ids:
            sender_label = (request.user.get_full_name() or request.user.username).strip()
            for uid in recipient_ids:
                create_notification(
                    get_user_model().objects.filter(pk=uid, is_active=True, is_deleted=False).first(),
                    kind="group",
                    title=f"{group.name}: {sender_label}",
                    message=preview,
                    action_path="/groups",
                    entity_type="group",
                    entity_display_id=str(group.id)[:8],
                )
        return Response(_serialize_group_msg(msg, request.user), status=status.HTTP_201_CREATED)


class GroupMessageAttachmentView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, group_id, message_id):
        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        msg = get_object_or_404(GroupMessage, id=message_id, group=group)
        if not msg.attachment_data_encrypted:
            return Response({"detail": "No attachment on this message."}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {
                "name": msg.attachment_name,
                "mime": msg.attachment_mime,
                "size": msg.attachment_size,
                "data_url": decrypt_text(msg.attachment_data_encrypted),
            }
        )


class GroupInviteMemberView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, group_id):
        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        username = (request.data.get("username") or "").strip().lstrip("@")
        if not username:
            return Response({"detail": "Enter a Finubria username to invite."}, status=status.HTTP_400_BAD_REQUEST)
        target = get_user_model().objects.filter(
            username__iexact=username,
            is_active=True,
            is_deleted=False,
        ).first()
        if not target:
            return Response(
                {"detail": f"User '@{username}' does not exist or is inactive on Finubria."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if GroupMember.objects.filter(group=group, user=target, is_active=True, is_current=True, is_deleted=False).exists():
            return Response({"detail": f"@{target.username} is already in this group."}, status=status.HTTP_400_BAD_REQUEST)
        member = GroupMember.objects.create(
            group=group,
            user=target,
            display_name=(target.get_full_name() or target.username).strip(),
            role=GroupMember.Role.MEMBER,
            is_active=True,
            is_current=True,
            is_deleted=False,
        )
        updated_member_count = GroupMember.objects.filter(
            group=group,
            is_active=True,
            is_current=True,
            is_deleted=False,
        ).count()
        inviter_name = (request.user.get_full_name() or request.user.username).strip()
        create_notification(
            target,
            kind="group",
            title=f"Added to group: {group.name}",
            message=f"{inviter_name} (@{request.user.username}) added you to '{group.name}'.",
            action_path="/groups",
            entity_type="group",
            entity_display_id=str(group.id)[:8],
        )
        # Best-effort email notification when user has an email address
        if (target.email or "").strip():
            try:
                from apps.core.email_service import is_email_configured, send_app_email

                if is_email_configured():
                    send_app_email(
                        subject=f"Finubria: You were added to {group.name}",
                        body=(
                            f"Hi {member.display_name},\n\n"
                            f"{inviter_name} (@{request.user.username}) added you to the group '{group.name}' on Finubria.\n"
                            "Open Groups in Finubria to view messages and join the conversation.\n\n"
                            "— Finubria"
                        ),
                        recipient=target.email.strip(),
                    )
            except Exception:
                pass
        return Response(
            {
                "id": str(member.id),
                "username": target.username,
                "display_name": member.display_name,
                "member_count": updated_member_count,
                "detail": f"@{target.username} added to {group.name}!",
            },
            status=status.HTTP_201_CREATED,
        )


class GroupInviteLinkView(APIView):
    """Returns or resets the shareable invite link token for a FinancialGroup."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, group_id):
        import secrets

        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        if not group.invite_token:
            group.invite_token = secrets.token_urlsafe(16)[:32]
            group.save(update_fields=["invite_token"])
        return Response(
            {
                "invite_token": group.invite_token,
                "invite_path": f"/groups?join={group.invite_token}",
            }
        )

    def post(self, request, group_id):
        import secrets

        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        if group.owner_id != request.user.id:
            raise PermissionDenied("Only the group owner can reset the invite link.")
        group.invite_token = secrets.token_urlsafe(16)[:32]
        group.save(update_fields=["invite_token"])
        return Response(
            {
                "invite_token": group.invite_token,
                "invite_path": f"/groups?join={group.invite_token}",
                "detail": "New invite link generated. Old links no longer work.",
            }
        )


class GroupJoinByTokenView(APIView):
    """Joins a FinancialGroup using a shareable invite link token."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, token):
        group = FinancialGroup.objects.filter(
            invite_token=token.strip(),
            is_deleted=False,
            is_active=True,
            is_current=True,
        ).first()
        if not group:
            return Response(
                {"detail": "This invite link is invalid or has been reset."},
                status=status.HTTP_404_NOT_FOUND,
            )
        already = (
            group.owner_id == request.user.id
            or GroupMember.objects.filter(
                group=group,
                user=request.user,
                is_active=True,
                is_current=True,
                is_deleted=False,
            ).exists()
        )
        if not already:
            GroupMember.objects.create(
                group=group,
                user=request.user,
                display_name=(request.user.get_full_name() or request.user.username).strip(),
                role=GroupMember.Role.MEMBER,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
            joiner_name = (request.user.get_full_name() or request.user.username).strip()
            notify_ids = set(
                GroupMember.objects.filter(
                    group=group,
                    is_active=True,
                    is_current=True,
                    is_deleted=False,
                )
                .exclude(user_id=request.user.id)
                .values_list("user_id", flat=True)
            )
            if group.owner_id != request.user.id:
                notify_ids.add(group.owner_id)
            for uid in notify_ids:
                create_notification(
                    get_user_model().objects.filter(pk=uid, is_active=True, is_deleted=False).first(),
                    kind="group",
                    title=f"New member in {group.name}",
                    message=f"{joiner_name} (@{request.user.username}) joined '{group.name}' via invite link.",
                    action_path="/groups",
                    entity_type="group",
                    entity_display_id=str(group.id)[:8],
                )
        updated_member_count = GroupMember.objects.filter(
            group=group,
            is_active=True,
            is_current=True,
            is_deleted=False,
        ).count()
        return Response(
            {
                "group_id": str(group.id),
                "group_name": group.name,
                "member_count": updated_member_count,
                "already_member": already,
                "detail": (
                    f"You're already in {group.name}."
                    if already
                    else f"Joined {group.name} successfully!"
                ),
            }
        )


class GroupMembersView(APIView):
    """Returns active members of a group so users can view, invite, remove, or leave."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, group_id):
        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        members = (
            GroupMember.objects.filter(
                group=group,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
            .select_related("user")
            .order_by("joined_at", "pk")
        )
        results = [
            {
                "id": str(m.id),
                "user_id": str(m.user_id),
                "username": m.user.username,
                "display_name": (m.user.get_full_name() or m.display_name or m.user.username).strip(),
                "avatar_url": m.user.avatar_url or "",
                "role": m.role,
                "is_owner": m.user_id == group.owner_id,
                "is_me": m.user_id == request.user.id,
                "joined_at": m.joined_at.isoformat() if m.joined_at else None,
            }
            for m in members
        ]
        return Response(
            {
                "group_id": str(group.id),
                "group_name": group.name,
                "purpose": group.purpose,
                "member_count": len(results),
                "is_current_user_owner": group.owner_id == request.user.id,
                "members": results,
            }
        )


class GroupMemberRemoveView(APIView):
    """Allows group owner to remove any member, or a non-owner member to leave the group."""

    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, group_id, member_id):
        group = get_object_or_404(FinancialGroup, id=group_id, is_deleted=False)
        _ensure_group_member(group, request.user)
        member = get_object_or_404(
            GroupMember.objects.select_related("user"),
            id=member_id,
            group=group,
            is_active=True,
            is_current=True,
            is_deleted=False,
        )
        if member.user_id == group.owner_id:
            return Response(
                {"detail": "The group owner cannot be removed from the group."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        is_owner = group.owner_id == request.user.id
        is_self = member.user_id == request.user.id
        if not (is_owner or is_self):
            return Response(
                {"detail": "Only the group admin can remove other members."},
                status=status.HTTP_403_FORBIDDEN,
            )
        member.is_active = False
        member.is_current = False
        member.is_deleted = True
        member.save(update_fields=["is_active", "is_current", "is_deleted"])

        if not is_self:
            remover = (request.user.get_full_name() or request.user.username).strip()
            create_notification(
                member.user,
                kind="group",
                title=f"Removed from group: {group.name}",
                message=f"{remover} removed you from '{group.name}'.",
                action_path="/groups",
                entity_type="group",
                entity_display_id=str(group.id)[:8],
            )

        updated_count = GroupMember.objects.filter(
            group=group,
            is_active=True,
            is_current=True,
            is_deleted=False,
        ).count()
        return Response(
            {
                "removed_member_id": str(member.id),
                "left_group": is_self,
                "member_count": updated_count,
                "detail": (
                    f"You left {group.name}."
                    if is_self
                    else f"@{member.user.username} removed from {group.name}."
                ),
            }
        )
