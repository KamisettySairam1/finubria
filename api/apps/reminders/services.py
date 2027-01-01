"""Automated reminder email & in-app notification service (24h before due & at/after due time)."""

from __future__ import annotations

import logging
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Q
from django.utils import timezone

from apps.core.email_service import get_email_provider, is_email_configured, send_app_email
from apps.notifications.services import create_notification
from .models import Reminder

logger = logging.getLogger(__name__)


def _format_user_local(dt, user) -> str:
    tz_name = (getattr(user, "preferred_timezone", "") or "Asia/Kolkata").strip()
    try:
        tz = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError):
        tz = ZoneInfo("Asia/Kolkata")
    local_dt = dt.astimezone(tz)
    return local_dt.strftime("%d %b %Y, %I:%M %p %Z")


def send_due_reminder_emails(user=None) -> dict:
    """Finds open reminders due within 24 hours or already due/overdue.

    - Sends an in-app Notification bell alert showing exact scheduled date & time
      (in the user's preferred timezone) whenever a reminder enters the due-soon
      or overdue window.
    - Sends an email via Brevo/Resend/SMTP when configured.
    - Uses smart stage-aware cooldown: if a 'Due soon' alert was sent BEFORE due_at,
      a fresh 'Overdue / Due now' alert + email fires once due_at arrives!
    - When `user` is supplied, checks only that user's reminders (fast inline sync).
    """
    now = timezone.now()
    soon_window = now + timedelta(hours=24)
    overdue_cooldown = now - timedelta(hours=20)

    qs = Reminder.objects.filter(
        is_active=True,
        is_current=True,
        is_deleted=False,
        status=Reminder.Status.OPEN,
        payment_confirmed=False,
        due_at__lte=soon_window,
    ).select_related("user")

    if user is not None:
        qs = qs.filter(user=user)

    candidates = list(qs)
    email_mode = get_email_provider()
    can_email = is_email_configured()
    sent_count = 0
    notified_count = 0
    skipped_count = 0

    for reminder in candidates:
        is_overdue = reminder.due_at <= now
        last_sent = reminder.last_auto_sent_at

        # Stage-aware cooldown check:
        # 1) Never sent -> send now!
        # 2) Previously sent BEFORE due_at, and NOW reminder is overdue/due -> send fresh overdue alert!
        # 3) Otherwise respect 20h cooldown so we don't spam.
        if last_sent is not None:
            crossed_into_overdue = is_overdue and last_sent < reminder.due_at
            if not crossed_into_overdue and last_sent > overdue_cooldown:
                continue

        recipient_email = (reminder.recipient_email or reminder.user.email or "").strip().lower()
        timing_label = "Overdue" if is_overdue else "Scheduled soon"
        due_display = _format_user_local(reminder.due_at, reminder.user)
        subject = f"Finubria Reminder ({timing_label}): {reminder.title}"
        body = (
            f"Hello {reminder.recipient_name or reminder.user.get_full_name() or reminder.user.username},\n\n"
            f"This is an automated Finubria reminder ({timing_label}):\n"
            f"• Item: {reminder.title}\n"
            f"• Scheduled for: {due_display}\n"
            + (f"• Repeat: {reminder.repeat_mode.capitalize()}\n" if getattr(reminder, "repeat_mode", "once") != "once" else "")
            + (f"• Notes: {reminder.notes}\n" if reminder.notes else "")
            + "\nHas this payment been completed?\n"
            "Open Finubria → Reminders to confirm your payment and mark it done.\n\n"
            "— Finubria · Your money. Your trust. Your control."
        )

        # Always add a clear in-app Notification bell alert with exact scheduled time
        email_note = (
            f" Email sent to {recipient_email}."
            if (recipient_email and can_email)
            else ""
        )
        if recipient_email and can_email:
            try:
                send_app_email(subject=subject, body=body, recipient=recipient_email)
                sent_count += 1
            except Exception as exc:
                logger.warning("Auto reminder email failed for reminder %s: %s", reminder.id, exc)
                email_note = ""
                skipped_count += 1
        else:
            skipped_count += 1

        create_notification(
            reminder.user,
            kind="reminder",
            title=f"Reminder {timing_label}: {reminder.title}",
            message=f"Scheduled for {due_display}.{email_note} Tap to review or confirm payment.",
            action_path="/reminders",
            entity_type="reminder",
            entity_display_id=str(reminder.id)[:8],
        )
        notified_count += 1

        reminder.last_auto_sent_at = now
        reminder.save(update_fields=["last_auto_sent_at", "updated_at"])

    return {
        "checked": len(candidates),
        "emailed": sent_count,
        "notified": notified_count,
        "skipped_email": skipped_count,
        "email_mode": email_mode,
    }
