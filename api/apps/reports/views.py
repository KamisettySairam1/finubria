from calendar import month_abbr
from datetime import date
from decimal import Decimal

from django.db.models import Q, Sum
from django.db.models.functions import TruncMonth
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
from apps.finance.recurring import recurring_applies_to_month
from apps.loans.models import Loan

from .serializers import FinancialSummarySerializer


def six_month_window(today: date) -> list[date]:
    months = []
    year, month = today.year, today.month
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
        today = timezone.localdate()
        period_param = (request.query_params.get("period") or "month").strip().lower()
        is_year = period_param == "year"
        period = "year" if is_year else "month"

        if is_year:
            period_start = date(today.year, 1, 1)
            period_months = today.month
            period_label = f"{today.year} YTD ({period_months} mo)"
            chart_months = [date(today.year, m, 1) for m in range(1, today.month + 1)]
        else:
            period_start = date(today.year, today.month, 1)
            period_months = 1
            period_label = f"{month_abbr[today.month]} {today.year}"
            chart_months = six_month_window(today)

        period_transactions = FinanceTransaction.objects.filter(
            user=request.user,
            is_deleted=False,
            is_active=True,
            is_current=True,
            approval_status__in=(
                FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                FinanceTransaction.ApprovalStatus.APPROVED,
            ),
            transaction_date__gte=period_start,
            transaction_date__lte=today,
        )
        period_totals = period_transactions.aggregate(
            income=Sum("amount", filter=Q(kind=FinanceTransaction.Kind.INCOME)),
            expenses=Sum("amount", filter=Q(kind=FinanceTransaction.Kind.EXPENSE)),
        )
        # Recurring monthly transactions started BEFORE the current month carry forward automatically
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
                transaction_date__lte=today,
            ).filter(
                Q(recurring_end_date__isnull=True) | Q(recurring_end_date__gte=chart_months[0])
            )
        )
        period_month_list = [
            date(today.year, m, 1)
            for m in range(1 if is_year else today.month, today.month + 1)
        ]
        recurring_income_add = Decimal("0.00")
        recurring_expense_add = Decimal("0.00")
        category_map: dict[str, Decimal] = {}
        for row in (
            period_transactions.filter(kind=FinanceTransaction.Kind.EXPENSE)
            .values("category")
            .annotate(amount=Sum("amount"))
        ):
            category_map[row["category"]] = row["amount"] or Decimal("0.00")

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
        additional_income = (period_totals["income"] or Decimal("0.00")) + recurring_income_add
        income = base_period_income + additional_income
        expenses = (period_totals["expenses"] or Decimal("0.00")) + recurring_expense_add
        category_breakdown = sorted(
            [{"category": cat, "amount": amt} for cat, amt in category_map.items()],
            key=lambda item: (-item["amount"], item["category"]),
        )

        monthly_records = (
            FinanceTransaction.objects.filter(
                user=request.user,
                is_deleted=False,
                is_active=True,
                is_current=True,
                approval_status__in=(
                    FinanceTransaction.ApprovalStatus.NOT_REQUIRED,
                    FinanceTransaction.ApprovalStatus.APPROVED,
                ),
                transaction_date__gte=chart_months[0],
                transaction_date__lte=today,
            )
            .annotate(month=TruncMonth("transaction_date"))
            .values("month")
            .annotate(
                income=Sum("amount", filter=Q(kind=FinanceTransaction.Kind.INCOME)),
                expenses=Sum("amount", filter=Q(kind=FinanceTransaction.Kind.EXPENSE)),
            )
        )
        monthly_by_date = {
            date(record["month"].year, record["month"].month, 1): record
            for record in monthly_records
        }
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
            cash_flow.append(
                {
                    "month": month_abbr[month.month],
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
