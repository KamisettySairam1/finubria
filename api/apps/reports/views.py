from calendar import month_abbr, monthrange
from datetime import date
from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.finance.models import (
    FinanceAccount,
    FinanceTransaction,
    FinancialAsset,
    FinancialLiability,
)
from apps.finance.recurring import recurring_applies_to_month, tx_counts_in_month
from apps.loans.models import Loan

from .serializers import FinancialSummarySerializer

APP_LAUNCH_YEAR = 2026


def user_local_today(user) -> date:
    """Computes 'today' in the user's preferred timezone (defaults to Asia/Kolkata)."""
    tz_name = (getattr(user, "preferred_timezone", "") or "Asia/Kolkata").strip()
    try:
        tz = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError):
        tz = ZoneInfo("Asia/Kolkata")
    return timezone.now().astimezone(tz).date()


def six_month_window(anchor: date) -> list[date]:
    months = []
    year, month = anchor.year, anchor.month
    for _ in range(5):
        month -= 1
        if month == 0:
            year -= 1
            month = 12
    for _ in range(6):
        months.append(date(year, month, 1))
        month += 1
        if month == 13:
            year += 1
            month = 1
    return months


class FinancialSummaryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        today = user_local_today(request.user)
        min_year = APP_LAUNCH_YEAR
        max_year = max(today.year + 1, 2028)
        available_years = list(range(min_year, max_year + 1))

        period_param = (request.query_params.get("period") or "month").strip().lower()
        is_year = period_param == "year"
        period = "year" if is_year else "month"

        raw_year = request.query_params.get("year")
        raw_month = request.query_params.get("month")
        try:
            selected_year = int(raw_year) if raw_year else today.year
        except (TypeError, ValueError):
            selected_year = today.year
        selected_year = max(min_year, min(max_year, selected_year))

        try:
            selected_month = int(raw_month) if raw_month else today.month
        except (TypeError, ValueError):
            selected_month = today.month
        selected_month = max(1, min(12, selected_month))

        if is_year:
            period_start = date(selected_year, 1, 1)
            if selected_year == today.year:
                period_end = today
                period_months = today.month
                period_label = f"{selected_year} YTD ({period_months} mo)"
                chart_months = [date(selected_year, m, 1) for m in range(1, today.month + 1)]
                period_month_list = [date(selected_year, m, 1) for m in range(1, today.month + 1)]
            else:
                period_end = date(selected_year, 12, 31)
                period_months = 12
                period_label = f"{selected_year}"
                chart_months = [date(selected_year, m, 1) for m in range(1, 13)]
                period_month_list = [date(selected_year, m, 1) for m in range(1, 13)]
        else:
            last_day = monthrange(selected_year, selected_month)[1]
            period_start = date(selected_year, selected_month, 1)
            period_end = date(selected_year, selected_month, last_day)
            period_months = 1
            period_label = f"{month_abbr[selected_month]} {selected_year}"
            chart_months = six_month_window(period_start)
            period_month_list = [period_start]

        period_transactions = list(
            FinanceTransaction.objects.filter(
                user=request.user,
                is_deleted=False,
                is_active=True,
                is_current=True,
                approval_status__in=(
                    FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                    FinanceTransaction.ApprovalStatus.APPROVED,
                ),
                transaction_date__gte=period_start,
                transaction_date__lte=period_end,
            )
        )
        included_period_txs = [
            tx for tx in period_transactions if tx_counts_in_month(tx, date(tx.transaction_date.year, tx.transaction_date.month, 1))
        ]
        direct_income = sum(
            (tx.amount for tx in included_period_txs if tx.kind == FinanceTransaction.Kind.INCOME),
            Decimal("0.00"),
        )
        direct_expenses = sum(
            (tx.amount for tx in included_period_txs if tx.kind == FinanceTransaction.Kind.EXPENSE),
            Decimal("0.00"),
        )

        # Recurring monthly transactions started BEFORE the selected month carry forward automatically
        # for every active month until their recurring_months schedule completes (zero double-counting).
        recurring_monthly_txs = list(
            FinanceTransaction.objects.filter(
                user=request.user,
                is_deleted=False,
                is_active=True,
                is_current=True,
                approval_status__in=(
                    FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                    FinanceTransaction.ApprovalStatus.APPROVED,
                ),
                frequency=FinanceTransaction.Frequency.MONTHLY,
                transaction_date__lte=period_end,
            ).filter(
                Q(recurring_end_date__isnull=True) | Q(recurring_end_date__gte=chart_months[0])
            )
        )

        recurring_income_add = Decimal("0.00")
        recurring_expense_add = Decimal("0.00")
        category_map: dict[str, Decimal] = {}
        for tx in included_period_txs:
            if tx.kind == FinanceTransaction.Kind.EXPENSE:
                category_map[tx.category] = category_map.get(tx.category, Decimal("0.00")) + tx.amount

        for rtx in recurring_monthly_txs:
            for m_date in period_month_list:
                if recurring_applies_to_month(rtx, m_date, exclude_start_month=True):
                    if rtx.kind == FinanceTransaction.Kind.INCOME:
                        recurring_income_add += rtx.amount
                    elif rtx.kind == FinanceTransaction.Kind.EXPENSE:
                        recurring_expense_add += rtx.amount
                        category_map[rtx.category] = (
                            category_map.get(rtx.category, Decimal("0.00")) + rtx.amount
                        )

        monthly_take_home_income = request.user.monthly_take_home_income
        base_monthly_income = monthly_take_home_income or Decimal("0.00")
        base_period_income = base_monthly_income * period_months
        additional_income = direct_income + recurring_income_add
        income = base_period_income + additional_income
        expenses = direct_expenses + recurring_expense_add
        category_breakdown = sorted(
            [{"category": cat, "amount": amt} for cat, amt in category_map.items()],
            key=lambda item: (-item["amount"], item["category"]),
        )

        chart_txs = FinanceTransaction.objects.filter(
            user=request.user,
            is_deleted=False,
            is_active=True,
            is_current=True,
            approval_status__in=(
                FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                FinanceTransaction.ApprovalStatus.APPROVED,
            ),
            transaction_date__gte=chart_months[0],
            transaction_date__lte=period_end,
        )
        monthly_by_date: dict[date, dict[str, Decimal]] = {}
        for tx in chart_txs:
            m_first = date(tx.transaction_date.year, tx.transaction_date.month, 1)
            if not tx_counts_in_month(tx, m_first):
                continue
            bucket = monthly_by_date.setdefault(m_first, {"income": Decimal("0.00"), "expenses": Decimal("0.00")})
            if tx.kind == FinanceTransaction.Kind.INCOME:
                bucket["income"] += tx.amount
            elif tx.kind == FinanceTransaction.Kind.EXPENSE:
                bucket["expenses"] += tx.amount
        cash_flow = []
        for month in chart_months:
            rec_inc = Decimal("0.00")
            rec_exp = Decimal("0.00")
            for rtx in recurring_monthly_txs:
                if recurring_applies_to_month(rtx, month, exclude_start_month=True):
                    if rtx.kind == FinanceTransaction.Kind.INCOME:
                        rec_inc += rtx.amount
                    elif rtx.kind == FinanceTransaction.Kind.EXPENSE:
                        rec_exp += rtx.amount
            label = (
                f"{month_abbr[month.month]} '{str(month.year)[2:]}"
                if not is_year and month.year != selected_year
                else month_abbr[month.month]
            )
            cash_flow.append(
                {
                    "month": label,
                    "income": base_monthly_income
                    + (monthly_by_date.get(month, {}).get("income") or Decimal("0.00"))
                    + rec_inc,
                    "expenses": (monthly_by_date.get(month, {}).get("expenses") or Decimal("0.00"))
                    + rec_exp,
                }
            )

        loans = Loan.objects.filter(
            user=request.user,
            is_deleted=False,
            is_active=True,
            is_current=True,
        )
        lent = loans.filter(
            direction=Loan.Direction.LENT,
        ).aggregate(total=Sum("outstanding"))["total"] or Decimal("0.00")
        borrowed = loans.filter(
            direction=Loan.Direction.BORROWED,
        ).aggregate(total=Sum("outstanding"))["total"] or Decimal("0.00")
        balance = FinanceAccount.objects.filter(
            user=request.user,
            is_deleted=False,
            is_active=True,
            is_current=True,
        ).aggregate(total=Sum("balance"))["total"] or Decimal("0.00")
        assets = FinancialAsset.objects.filter(
            user=request.user,
            is_deleted=False,
            is_active=True,
            is_current=True,
        ).aggregate(total=Sum("value"))["total"] or Decimal("0.00")
        liabilities = FinancialLiability.objects.filter(
            user=request.user,
            is_deleted=False,
            is_active=True,
            is_current=True,
        ).aggregate(total=Sum("outstanding_amount"))["total"] or Decimal("0.00")
        total_owned = balance + assets + lent
        total_owed = borrowed + liabilities
        net_position = total_owned - total_owed
        savings_rate = (
            ((income - expenses) / income * Decimal("100")).quantize(Decimal("0.01"))
            if income
            else Decimal("0.00")
        )
        payload = {
            "period": period,
            "period_label": period_label,
            "period_months": period_months,
            "selected_year": selected_year,
            "selected_month": selected_month,
            "available_years": available_years,
            "annual_gross_income": request.user.annual_gross_income,
            "monthly_take_home_income": monthly_take_home_income,
            "estimated_monthly_surplus": (
                income - expenses
                if monthly_take_home_income is not None or additional_income > 0
                else None
            ),
            "income": income,
            "base_monthly_income": base_monthly_income,
            "base_period_income": base_period_income,
            "additional_income": additional_income,
            "expenses": expenses,
            "balance": balance,
            "assets": assets,
            "liabilities": liabilities,
            "lent": lent,
            "borrowed": borrowed,
            "total_owned": total_owned,
            "total_owed": total_owed,
            "cash_flow": income - expenses,
            "net_position": net_position,
            "savings_rate": savings_rate,
            "monthly_cash_flow": cash_flow,
            "category_breakdown": category_breakdown,
        }
        serializer = FinancialSummarySerializer(payload)
        return Response(serializer.data)
