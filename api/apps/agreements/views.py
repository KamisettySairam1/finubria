from datetime import date as _date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.notifications.services import create_notification

from .models import MutualAgreement

User = get_user_model()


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
        "initiator_username": item.initiator.username,
        "initiator_name": (item.initiator.get_full_name() or item.initiator.username).strip(),
        "counterparty_username": item.counterparty.username,
        "counterparty_name": (item.counterparty.get_full_name() or item.counterparty.username).strip(),
        "is_initiator": is_initiator,
        "initiator_approved_at": item.initiator_approved_at.isoformat() if item.initiator_approved_at else None,
        "counterparty_approved_at": item.counterparty_approved_at.isoformat() if item.counterparty_approved_at else None,
        "rejection_reason": item.rejection_reason,
        "can_respond": (not is_initiator) and item.status == MutualAgreement.Status.PENDING,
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
        username = (request.data.get("counterparty_username") or "").strip().lstrip("@")
        if not username:
            return Response({"detail": "Enter the other member's username."}, status=status.HTTP_400_BAD_REQUEST)
        counterparty = User.objects.filter(username__iexact=username, is_active=True, is_deleted=False).first()
        if not counterparty:
            return Response({"detail": "No active Finubria user found with that username."}, status=status.HTTP_404_NOT_FOUND)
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

        mode = (request.data.get("agreement_mode") or "virtual").strip().lower()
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

        item = MutualAgreement.objects.create(
            initiator=request.user,
            counterparty=counterparty,
            title=title,
            agreement_mode=mode,
            direction=direction,
            amount=amount,
            currency=(request.data.get("currency") or request.user.preferred_currency or "INR").strip().upper()[:3],
            transaction_date=tx_date,
            terms=(request.data.get("terms") or "").strip()[:2000],
            reference_note=(request.data.get("reference_note") or "").strip()[:180],
            initiator_approved_at=timezone.now(),
            status=MutualAgreement.Status.PENDING,
        )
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
