from datetime import date as _date
from decimal import Decimal
import re

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.encryption import decrypt_text, encrypt_text
from apps.notifications.services import create_notification

from .models import MutualAgreement

User = get_user_model()
PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
ALLOWED_PHOTO_MIMES = {"image/jpeg", "image/png", "image/webp"}
MAX_PHOTO_DATA_LEN = 4_200_000


def _serialize(item: MutualAgreement, current_user):
    is_initiator = item.initiator_id == current_user.id
    return {
        "id": str(item.id),
        "display_id": item.display_id,
        "title": item.title,
        "agreement_mode": item.agreement_mode,
        "direction": item.direction,
        "amount": str(item.amount),
        "currency": item.currency,
        "transaction_date": item.transaction_date.isoformat(),
        "terms": item.terms,
        "reference_note": item.reference_note,
        "status": item.status,
        "is_external": item.is_external,
        "external_name": item.external_name,
        "external_pan_masked": item.external_pan_masked,
        "external_description": item.external_description,
        "has_external_photo": bool(item.external_photo_encrypted),
        "initiator_username": item.initiator.username,
        "initiator_name": (item.initiator.get_full_name() or item.initiator.username).strip(),
        "counterparty_username": item.counterparty.username if item.counterparty else "",
        "counterparty_name": (
            (item.counterparty.get_full_name() or item.counterparty.username).strip()
            if item.counterparty
            else item.external_name
        ),
        "is_initiator": is_initiator,
        "initiator_approved_at": item.initiator_approved_at.isoformat() if item.initiator_approved_at else None,
        "counterparty_approved_at": item.counterparty_approved_at.isoformat() if item.counterparty_approved_at else None,
        "rejection_reason": item.rejection_reason,
        "can_respond": (not item.is_external) and (not is_initiator) and item.status == MutualAgreement.Status.PENDING,
        "can_cancel": is_initiator and item.status == MutualAgreement.Status.PENDING,
        "created_at": item.created_at.isoformat(),
        "updated_at": item.updated_at.isoformat(),
    }


class MutualAgreementListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        items = (
            MutualAgreement.objects.select_related("initiator", "counterparty")
            .filter(Q(initiator=request.user) | Q(counterparty=request.user))
        )
        return Response([_serialize(x, request.user) for x in items])

    def post(self, request):
        is_external = bool(request.data.get("is_external", False))
        counterparty = None
        external_name = ""
        external_pan_enc = ""
        external_pan_masked = ""
        external_desc = ""
        external_photo_enc = ""
        external_photo_mime = ""

        if is_external:
            external_name = (request.data.get("external_name") or "").strip()[:120]
            raw_pan = (request.data.get("external_pan") or "").strip().upper()
            external_desc = (request.data.get("external_description") or "").strip()[:1000]
            photo_data = (request.data.get("external_photo_data") or "").strip()
            photo_mime = (request.data.get("external_photo_mime") or "image/jpeg").strip().lower()[:40]

            if not external_name:
                return Response({"detail": "Enter the external person's full name."}, status=status.HTTP_400_BAD_REQUEST)
            if not PAN_RE.match(raw_pan):
                return Response({"detail": "Enter a valid PAN number (e.g. ABCDE1234F)."}, status=status.HTTP_400_BAD_REQUEST)
            if not external_desc:
                return Response({"detail": "Add a brief description of the agreement / verification."}, status=status.HTTP_400_BAD_REQUEST)
            if not photo_data or not photo_data.startswith("data:") or photo_mime not in ALLOWED_PHOTO_MIMES:
                return Response({"detail": "Capture or upload a verification photo (JPEG, PNG, or WebP)."}, status=status.HTTP_400_BAD_REQUEST)
            if len(photo_data) > MAX_PHOTO_DATA_LEN:
                return Response({"detail": "Verification photo is too large (max 3 MB)."}, status=status.HTTP_400_BAD_REQUEST)

            external_pan_enc = encrypt_text(raw_pan)
            external_pan_masked = f"******{raw_pan[-4:]}"
            external_photo_enc = encrypt_text(photo_data)
            external_photo_mime = photo_mime
        else:
            username = (request.data.get("counterparty_username") or "").strip().lstrip("@")
            if not username:
                return Response({"detail": "Enter the other member's username."}, status=status.HTTP_400_BAD_REQUEST)
            counterparty = User.objects.filter(username__iexact=username, is_active=True, is_deleted=False).first()
            if not counterparty:
                return Response(
                    {"detail": f"User '@{username}' does not exist or is inactive on Finubria. Switch to External verification for outside persons."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if counterparty.id == request.user.id:
                return Response({"detail": "You cannot create a mutual agreement with yourself."}, status=status.HTTP_400_BAD_REQUEST)

        title = (request.data.get("title") or "").strip()[:140]
        if not title:
            return Response({"detail": "Please add a title for this transaction."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            amount = Decimal(str(request.data.get("amount") or "0")).quantize(Decimal("0.01"))
        except Exception:
            return Response({"detail": "Enter a valid positive amount."}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return Response({"detail": "Amount must be greater than zero."}, status=status.HTTP_400_BAD_REQUEST)

        mode = (request.data.get("agreement_mode") or ("physical" if is_external else "virtual")).strip().lower()
        if mode not in ("physical", "virtual"):
            mode = "virtual"
        direction = (request.data.get("direction") or "initiator_paid").strip().lower()
        if direction not in ("initiator_paid", "counterparty_paid"):
            direction = "initiator_paid"
        tx_date_raw = (request.data.get("transaction_date") or "").strip()
        try:
            tx_date = _date.fromisoformat(tx_date_raw) if tx_date_raw else timezone.localdate()
        except ValueError:
            tx_date = timezone.localdate()

        now = timezone.now()
        item = MutualAgreement.objects.create(
            initiator=request.user,
            counterparty=counterparty,
            is_external=is_external,
            external_name=external_name,
            external_pan_encrypted=external_pan_enc,
            external_pan_masked=external_pan_masked,
            external_description=external_desc,
            external_photo_encrypted=external_photo_enc,
            external_photo_mime=external_photo_mime,
            title=title,
            agreement_mode=mode,
            direction=direction,
            amount=amount,
            currency=(request.data.get("currency") or request.user.preferred_currency or "INR").strip().upper()[:3],
            transaction_date=tx_date,
            terms=(request.data.get("terms") or "").strip()[:2000],
            reference_note=(request.data.get("reference_note") or "").strip()[:180],
            initiator_approved_at=now,
            counterparty_approved_at=now if is_external else None,
            status=(
                MutualAgreement.Status.MUTUALLY_AGREED
                if is_external
                else MutualAgreement.Status.PENDING
            ),
        )
        if counterparty:
            create_notification(
                counterparty,
                kind="agreement",
                title=f"Mutual agreement request: {item.display_id}",
                message=f"{request.user.username} requested your approval for {item.currency} {item.amount} ({item.title}).",
                action_path="/agreements",
                entity_type="agreement",
                entity_display_id=item.display_id,
            )
        return Response(_serialize(item, request.user), status=status.HTTP_201_CREATED)


class MutualAgreementPhotoView(APIView):
    """Returns decrypted external verification photo for the agreement owner."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, agreement_id):
        item = get_object_or_404(MutualAgreement, id=agreement_id)
        if request.user.id not in (item.initiator_id, item.counterparty_id):
            return Response({"detail": "Not authorized."}, status=status.HTTP_403_FORBIDDEN)
        if not item.external_photo_encrypted:
            return Response({"detail": "No verification photo on this agreement."}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {
                "name": f"{item.display_id}-verification.jpg",
                "mime": item.external_photo_mime or "image/jpeg",
                "data_url": decrypt_text(item.external_photo_encrypted),
            }
        )


class MutualAgreementRespondView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, agreement_id):
        item = get_object_or_404(
            MutualAgreement.objects.select_related("initiator", "counterparty"),
            id=agreement_id,
        )
        action = (request.data.get("action") or "").strip().lower()
        reason = (request.data.get("reason") or "").strip()[:300]

        if action == "cancel":
            if item.initiator_id != request.user.id:
                return Response({"detail": "Only the initiator can cancel."}, status=status.HTTP_403_FORBIDDEN)
            if item.status != MutualAgreement.Status.PENDING:
                return Response({"detail": "Only pending agreements can be cancelled."}, status=status.HTTP_400_BAD_REQUEST)
            item.status = MutualAgreement.Status.CANCELLED
            item.rejection_reason = reason
            item.save(update_fields=["status", "rejection_reason", "updated_at"])
            return Response(_serialize(item, request.user))

        if item.counterparty_id != request.user.id:
            return Response({"detail": "Only the invited member can approve or reject."}, status=status.HTTP_403_FORBIDDEN)
        if item.status != MutualAgreement.Status.PENDING:
            return Response({"detail": "This agreement has already been finalized."}, status=status.HTTP_400_BAD_REQUEST)

        if action == "approve":
            item.counterparty_approved_at = timezone.now()
            if item.initiator_approved_at and item.counterparty_approved_at:
                item.status = MutualAgreement.Status.MUTUALLY_AGREED
            item.save(update_fields=["counterparty_approved_at", "status", "updated_at"])
            create_notification(
                item.initiator,
                kind="agreement",
                title=f"Agreement confirmed: {item.display_id}",
                message=f"{request.user.username} approved {item.title}. Both parties have mutually agreed.",
                action_path="/agreements",
                entity_type="agreement",
                entity_display_id=item.display_id,
            )
            return Response(_serialize(item, request.user))

        if action == "reject":
            item.status = MutualAgreement.Status.REJECTED
            item.rejection_reason = reason
            item.save(update_fields=["status", "rejection_reason", "updated_at"])
            create_notification(
                item.initiator,
                kind="agreement",
                title=f"Agreement rejected: {item.display_id}",
                message=f"{request.user.username} rejected {item.title}.{f' Reason: {reason}' if reason else ''}",
                action_path="/agreements",
                entity_type="agreement",
                entity_display_id=item.display_id,
            )
            return Response(_serialize(item, request.user))

        return Response({"detail": "Action must be approve, reject, or cancel."}, status=status.HTTP_400_BAD_REQUEST)
