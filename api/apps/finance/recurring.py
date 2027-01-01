"""Calendar-safe helpers for recurring monthly transactions (EMIs, loans, SIPs, rent)."""

from __future__ import annotations

from calendar import monthrange
from datetime import date
from decimal import Decimal


def add_months(base_date: date, months: int) -> date:
    """Adds `months` calendar months, clamping day to the target month's last day."""
    total = (base_date.year * 12 + (base_date.month - 1)) + months
    year, month_idx = divmod(total, 12)
    month = month_idx + 1
    day = min(base_date.day, monthrange(year, month)[1])
    return date(year, month, day)


def month_index(d: date) -> int:
    return d.year * 12 + (d.month - 1)


def compute_recurring_end_date(start_date: date, recurring_months: int | None) -> date | None:
    if not recurring_months or recurring_months < 1:
        return None
    return add_months(start_date, recurring_months - 1)


def year_month_key(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def tx_counts_in_month(tx, target_month_first: date) -> bool:
    """Returns False if user excluded this transaction globally or skipped it for this specific month."""
    if not getattr(tx, "include_in_monthly_calc", True):
        return False
    skipped = getattr(tx, "skipped_months", None) or []
    return year_month_key(target_month_first) not in skipped


def recurring_applies_to_month(tx, target_month_first: date, *, exclude_start_month: bool = False) -> bool:
    """Returns True if a monthly recurring transaction is active and included in `target_month_first`."""
    if getattr(tx, "frequency", "one_time") != "monthly":
        return False
    if not tx_counts_in_month(tx, target_month_first):
        return False
    start_idx = month_index(tx.transaction_date)
    target_idx = month_index(target_month_first)
    if exclude_start_month:
        if target_idx <= start_idx:
            return False
    elif target_idx < start_idx:
        return False

    months = getattr(tx, "recurring_months", None)
    if months is not None and months >= 1:
        end_idx = start_idx + (months - 1)
        return target_idx <= end_idx

    end_date = getattr(tx, "recurring_end_date", None)
    if end_date is not None:
        return target_idx <= month_index(end_date)

    return True


def compute_recurring_progress(tx, today: date | None = None) -> dict:
    """Computes live installment tracking metadata for a transaction."""
    if getattr(tx, "frequency", "one_time") != "monthly":
        return {
            "is_recurring_monthly": False,
            "recurring_months": None,
            "recurring_end_date": None,
            "months_completed": 0,
            "months_remaining": None,
            "total_commitment": None,
            "paid_to_date": None,
            "remaining_amount": None,
            "recurring_status": "none",
        }

    ref_today = today or date.today()
    start_idx = month_index(tx.transaction_date)
    today_idx = month_index(ref_today)
    duration = getattr(tx, "recurring_months", None)
    end_date = getattr(tx, "recurring_end_date", None) or compute_recurring_end_date(
        tx.transaction_date, duration
    )
    amount = Decimal(str(tx.amount))

    if today_idx < start_idx:
        completed = 0
        status = "upcoming"
    else:
        elapsed = (today_idx - start_idx) + 1
        if duration and duration >= 1:
            if elapsed >= duration:
                completed = duration
                status = "completed"
            else:
                completed = elapsed
                status = "active"
        else:
            completed = elapsed
            status = "ongoing"

    if duration and duration >= 1:
        remaining = max(0, duration - completed)
        total_commitment = (amount * duration).quantize(Decimal("0.01"))
        paid_to_date = (amount * completed).quantize(Decimal("0.01"))
        remaining_amount = (amount * remaining).quantize(Decimal("0.01"))
    else:
        remaining = None
        total_commitment = None
        paid_to_date = (amount * completed).quantize(Decimal("0.01"))
        remaining_amount = None

    return {
        "is_recurring_monthly": True,
        "recurring_months": duration,
        "recurring_end_date": end_date.isoformat() if end_date else None,
        "months_completed": completed,
        "months_remaining": remaining,
        "total_commitment": f"{total_commitment:.2f}" if total_commitment is not None else None,
        "paid_to_date": f"{paid_to_date:.2f}" if paid_to_date is not None else None,
        "remaining_amount": f"{remaining_amount:.2f}" if remaining_amount is not None else None,
        "recurring_status": status,
    }
