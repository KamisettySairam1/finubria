"""Monthly salary Budget Progress API & per-month Transaction inclusion toggle."""

from __future__ import annotations

import re
from calendar import month_abbr, monthrange
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.reports.views import user_local_today

from .models import FinanceTransaction, MonthlyBudget
from .recurring import recurring_applies_to_month, tx_counts_in_month

YEAR_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


class TransactionToggleMonthView(APIView):
    """Instantly marks a transaction (e.g. gold loan / flexible EMI) as included or skipped
    for a specific YYYY-MM month — without rewriting version history.
    """

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, tx_id):
        tx = get_object_or_404(
            FinanceTransaction,
            id=tx_id,
            user=request.user,
            is_deleted=False,
        )
        ym = (request.data.get("year_month") or "").strip()
        if not YEAR_MONTH_RE.match(ym):
            return Response(
                {"detail": "year_month must be in YYYY-MM format."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        included = bool(request.data.get("included", True))
        skipped = list(tx.skipped_months or [])
        if included:
            skipped = [m for m in skipped if m != ym]
            tx.include_in_monthly_calc = True
        else:
            if ym not in skipped:
                skipped.append(ym)
        tx.skipped_months = sorted(set(skipped))[-60:]
        tx.save(update_fields=["include_in_monthly_calc", "skipped_months", "updated_at"])
        return Response(
            {
                "id": str(tx.id),
                "year_month": ym,
                "included": included,
                "include_in_monthly_calc": tx.include_in_monthly_calc,
                "skipped_months": tx.skipped_months,
                "detail": (
                    f"Included in {ym} calculation."
                    if included
                    else f"Excluded from {ym} calculation (kept in history)."
                ),
            }
        )


class BudgetProgressView(APIView):
    """Computes salary allocation vs actual spending per category for a given month."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        today = user_local_today(request.user)
        try:
            year = int(request.query_params.get("year") or today.year)
        except (TypeError, ValueError):
            year = today.year
        try:
            month = int(request.query_params.get("month") or today.month)
        except (TypeError, ValueError):
            month = today.month
        year = max(2026, min(max(today.year + 1, 2028), year))
        month = max(1, min(12, month))

        last_day = monthrange(year, month)[1]
        month_start = date(year, month, 1)
        month_end = date(year, month, last_day)
        ym = f"{year:04d}-{month:02d}"

        salary = Decimal(str(request.user.monthly_take_home_income or "0.00"))
        budgets = list(
            MonthlyBudget.objects.filter(
                user=request.user,
                month=month_start,
                is_active=True,
                is_current=True,
                is_deleted=False,
            ).order_by("category")
        )

        # Direct expenses recorded in this month (honoring include_in_monthly_calc & skipped_months)
        direct_expenses = FinanceTransaction.objects.filter(
            user=request.user,
            kind=FinanceTransaction.Kind.EXPENSE,
            is_deleted=False,
            is_active=True,
            is_current=True,
            approval_status__in=(
                FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                FinanceTransaction.ApprovalStatus.APPROVED,
            ),
            transaction_date__gte=month_start,
            transaction_date__lte=month_end,
        )
        spent_by_cat: dict[str, Decimal] = {}
        display_cat: dict[str, str] = {}

        for tx in direct_expenses:
            if not tx_counts_in_month(tx, month_start):
                continue
            key = (tx.category or "other").strip().lower()
            spent_by_cat[key] = spent_by_cat.get(key, Decimal("0.00")) + tx.amount
            display_cat.setdefault(key, tx.category)

        # Carried-forward recurring monthly expenses active in this month
        recurring_expenses = FinanceTransaction.objects.filter(
            user=request.user,
            kind=FinanceTransaction.Kind.EXPENSE,
            frequency=FinanceTransaction.Frequency.MONTHLY,
            is_deleted=False,
            is_active=True,
            is_current=True,
            approval_status__in=(
                FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                FinanceTransaction.ApprovalStatus.APPROVED,
            ),
            transaction_date__lte=month_end,
        ).filter(
            Q(recurring_end_date__isnull=True) | Q(recurring_end_date__gte=month_start)
        )
        for rtx in recurring_expenses:
            if recurring_applies_to_month(rtx, month_start, exclude_start_month=True):
                key = (rtx.category or "other").strip().lower()
                spent_by_cat[key] = spent_by_cat.get(key, Decimal("0.00")) + rtx.amount
                display_cat.setdefault(key, rtx.category)

        budget_keys: set[str] = set()
        allocated_total = Decimal("0.00")
        budgeted_spent_total = Decimal("0.00")
        categories = []

        for b in budgets:
            key = (b.category or "other").strip().lower()
            budget_keys.add(key)
            limit_amt = Decimal(str(b.limit_amount))
            spent_amt = spent_by_cat.get(key, Decimal("0.00"))
            remaining = limit_amt - spent_amt
            pct = float(_q2((spent_amt / limit_amt) * Decimal("100"))) if limit_amt > 0 else 0.0
            allocated_total += limit_amt
            budgeted_spent_total += spent_amt

            if pct >= 100:
                cat_status = "over_budget"
                guidance = f"Over budget by ₹{_q2(abs(remaining)):,.2f}"
            elif pct >= 75:
                cat_status = "watch"
                guidance = f"Careful — {pct:.0f}% used, ₹{_q2(remaining):,.2f} left"
            else:
                cat_status = "on_track"
                guidance = f"Right direction — ₹{_q2(remaining):,.2f} left"

            categories.append(
                {
                    "id": str(b.id),
                    "category": b.category,
                    "limit_amount": f"{_q2(limit_amt):.2f}",
                    "spent_amount": f"{_q2(spent_amt):.2f}",
                    "remaining_amount": f"{_q2(remaining):.2f}",
                    "usage_pct": round(pct, 1),
                    "status": cat_status,
                    "guidance": guidance,
                }
            )

        unbudgeted = []
        unbudgeted_spent_total = Decimal("0.00")
        for key, amt in sorted(spent_by_cat.items(), key=lambda kv: -kv[1]):
            if key in budget_keys or amt <= 0:
                continue
            unbudgeted_spent_total += amt
            unbudgeted.append(
                {
                    "category": display_cat.get(key, key),
                    "spent_amount": f"{_q2(amt):.2f}",
                }
            )

        total_spent = budgeted_spent_total + unbudgeted_spent_total
        unallocated_salary = salary - allocated_total
        overall_pct = (
            float(_q2((budgeted_spent_total / allocated_total) * Decimal("100")))
            if allocated_total > 0
            else 0.0
        )
        pace_pct = (
            round((today.day / last_day) * 100, 1)
            if (year == today.year and month == today.month)
            else (100.0 if date(year, month, 1) < date(today.year, today.month, 1) else 0.0)
        )

        if allocated_total == 0:
            direction = "not_set"
            direction_label = "Set your monthly budgets to track pace"
        elif any(c["status"] == "over_budget" for c in categories) or overall_pct >= 100:
            direction = "over_budget"
            direction_label = "Over budget — pause non-essential spend"
        elif overall_pct >= 75 or (pace_pct > 0 and overall_pct > pace_pct + 18):
            direction = "watch"
            direction_label = "Spending faster than month pace — watch closely"
        else:
            direction = "on_track"
            direction_label = "Going in the right direction!"

        return Response(
            {
                "year": year,
                "month": month,
                "year_month": ym,
                "period_label": f"{month_abbr[month]} {year}",
                "monthly_salary": f"{_q2(salary):.2f}",
                "allocated_total": f"{_q2(allocated_total):.2f}",
                "unallocated_salary": f"{_q2(unallocated_salary):.2f}",
                "budgeted_spent_total": f"{_q2(budgeted_spent_total):.2f}",
                "unbudgeted_spent_total": f"{_q2(unbudgeted_spent_total):.2f}",
                "total_spent": f"{_q2(total_spent):.2f}",
                "remaining_budget": f"{_q2(allocated_total - budgeted_spent_total):.2f}",
                "overall_usage_pct": round(overall_pct, 1),
                "month_pace_pct": pace_pct,
                "direction": direction,
                "direction_label": direction_label,
                "categories": categories,
                "unbudgeted": unbudgeted,
            }
        )
