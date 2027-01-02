from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.lifecycle import versioned_queryset
from apps.core.versioning import soft_delete_record, update_version
from .models import Reminder
from .serializers import ReminderSerializer
from .services import send_due_reminder_emails


class ReminderViewSet(viewsets.ModelViewSet):
    serializer_class = ReminderSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        from django.db.models import Case, IntegerField, Value, When

        qs = Reminder.objects.filter(user=self.request.user).annotate(
            _status_rank=Case(
                When(status=Reminder.Status.OPEN, then=Value(0)),
                default=Value(1),
                output_field=IntegerField(),
            )
        ).order_by("_status_rank", "due_at")
        return versioned_queryset(
            qs,
            self.request.query_params,
            self.action,
        )

    def list(self, request, *args, **kwargs):
        # Opportunistically dispatch any due-soon / overdue notifications & emails for this user
        # so alerts trigger reliably even on Render Free without waiting for an external cron.
        try:
            send_due_reminder_emails(user=request.user)
        except Exception:
            pass
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save(
            user=self.request.user,
            is_active=True,
            is_current=True,
            is_deleted=False,
        )

    @transaction.atomic
    def perform_update(self, serializer):
        previous = self.get_object()
        _, updated, _ = update_version(serializer)
        # If a repeating reminder is marked completed, auto-schedule the next alarm cycle
        if (
            previous.status != Reminder.Status.COMPLETED
            and updated.status == Reminder.Status.COMPLETED
            and updated.repeat_mode in ("daily", "weekly", "monthly")
        ):
            from datetime import timedelta

            delta = (
                timedelta(days=1)
                if updated.repeat_mode == "daily"
                else timedelta(days=7)
                if updated.repeat_mode == "weekly"
                else timedelta(days=30)
            )
            next_due = updated.due_at + delta
            now = timezone.now()
            while next_due <= now:
                next_due += delta
            Reminder.objects.create(
                user=updated.user,
                title=updated.title,
                notes=updated.notes,
                due_at=next_due,
                repeat_mode=updated.repeat_mode,
                recipient_type=updated.recipient_type,
                recipient_name=updated.recipient_name,
                recipient_email=updated.recipient_email,
                recipient_phone=updated.recipient_phone,
                status=Reminder.Status.OPEN,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )

    @transaction.atomic
    def perform_destroy(self, instance):
        soft_delete_record(instance)

    @action(detail=True, methods=["post"], url_path="confirm-payment")
    @transaction.atomic
    def confirm_payment(self, request, pk=None):
        """One-click confirmation that a due/overdue reminder payment has been completed."""
        reminder = self.get_object()
        reminder.payment_confirmed = True
        reminder.payment_confirmed_at = timezone.now()
        reminder.status = Reminder.Status.COMPLETED
        reminder.save(
            update_fields=["payment_confirmed", "payment_confirmed_at", "status", "updated_at"]
        )
        return Response(self.get_serializer(reminder).data)


class AutoReminderTriggerView(APIView):
    """Secret-protected endpoint so an external cron (cron-job.org / GitHub Actions) can trigger
    due-soon & overdue reminder emails automatically. Always returns a tiny JSON payload
    so strict cron runners never fail with 'Response data too big'.
    """

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        expected = getattr(settings, "REMINDER_CRON_SECRET", "").strip()
        provided = (request.headers.get("X-Cron-Secret") or "").strip()
        authorized_staff = bool(request.user and request.user.is_authenticated and request.user.is_staff)
        if not authorized_staff:
            if not expected or provided != expected:
                return Response(
                    {"ok": False, "detail": "Unauthorized cron trigger."},
                    status=status.HTTP_403_FORBIDDEN,
                )
        try:
            result = send_due_reminder_emails()
            compact = {
                "ok": True,
                "checked": int(result.get("checked", 0)),
                "emailed": int(result.get("emailed", 0)),
                "notified": int(result.get("notified", 0)),
                "skipped_email": int(result.get("skipped_email", 0)),
            }
            return Response(compact, status=status.HTTP_200_OK)
        except Exception:
            return Response(
                {"ok": False, "detail": "Reminder run failed."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
