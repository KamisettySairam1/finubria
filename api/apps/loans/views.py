import re

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import audit_snapshot
from apps.core.lifecycle import versioned_queryset
from apps.core.versioning import soft_delete_record, update_version
from .calculations import (
    build_floating_stress_test,
    build_yearly_schedule,
    resolve_effective_rate,
    summarize_loan,
)
from .models import Loan, LoanAuditEvent
from .serializers import LoanSerializer


class LoanViewSet(viewsets.ModelViewSet):
    serializer_class = LoanSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        return versioned_queryset(
            Loan.objects.filter(user=self.request.user),
            self.request.query_params,
            self.action,
        )

    @transaction.atomic
    def perform_create(self, serializer):
        loan = serializer.save(
            user=self.request.user,
            is_active=True,
            is_current=True,
            is_deleted=False,
        )
        LoanAuditEvent.objects.create(
            user=self.request.user,
            loan=loan,
            action="created",
            new_state=audit_snapshot(self.get_serializer(loan).data),
        )

    @transaction.atomic
    def perform_update(self, serializer):
        previous_state = audit_snapshot(self.get_serializer(serializer.instance).data)
        previous, loan, action = update_version(serializer)
        if action == "unchanged":
            return
        LoanAuditEvent.objects.create(
            user=self.request.user,
            loan=loan,
            action=action,
            previous_state=previous_state,
            new_state=audit_snapshot(self.get_serializer(loan).data),
        )

    @transaction.atomic
    def perform_destroy(self, instance):
        previous_state = audit_snapshot(self.get_serializer(instance).data)
        instance = soft_delete_record(instance)
        LoanAuditEvent.objects.create(
            user=self.request.user,
            loan=instance,
            action="deleted",
            previous_state=previous_state,
            new_state={"is_active": False, "is_current": False, "is_deleted": True},
        )

    @action(detail=True, methods=["get"], url_path="schedule")
    def schedule(self, request, pk=None):
        loan = self.get_object()
        principal = float(loan.principal)
        rate_pct, is_estimated = resolve_effective_rate(loan)
        tenure = loan.tenure_months if (loan.has_monthly_repayment and loan.tenure_months) else 0
        return Response(
            {
                "reference": loan.reference,
                "currency": loan.currency,
                "loan_category": loan.loan_category,
                "lender_institution": loan.lender_institution,
                "interest_rate_type": loan.interest_rate_type,
                "benchmark_name": loan.benchmark_name,
                "rate_spread": str(loan.rate_spread) if loan.rate_spread is not None else None,
                "last_rate_reset_date": loan.last_rate_reset_date,
                "effective_annual_rate": round(rate_pct, 3),
                "is_rate_estimated": is_estimated,
                "tenure_months": tenure or None,
                "summary": summarize_loan(loan),
                "yearly_schedule": build_yearly_schedule(principal, rate_pct, tenure) if tenure else [],
                "stress_test": build_floating_stress_test(principal, rate_pct, tenure) if tenure else [],
                "disclaimer": (
                    "Indicative estimate based on reducing-balance math. "
                    "Verify exact EMI and floating reset dates on your bank statement."
                ),
            }
        )


class LoanToggleMonthView(APIView):
    """Instantly marks a flexible loan (e.g. Gold Loan) as paid/included or skipped for a YYYY-MM month."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, loan_id):
        loan = get_object_or_404(Loan, id=loan_id, user=request.user, is_deleted=False)
        ym = (request.data.get("year_month") or "").strip()
        if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$", ym):
            return Response({"detail": "year_month must be in YYYY-MM format."}, status=status.HTTP_400_BAD_REQUEST)
        included = bool(request.data.get("included", True))
        skipped = list(loan.skipped_months or [])
        if included:
            skipped = [m for m in skipped if m != ym]
            loan.include_in_monthly_calc = True
        else:
            if ym not in skipped:
                skipped.append(ym)
        loan.skipped_months = sorted(set(skipped))[-60:]
        loan.save(update_fields=["include_in_monthly_calc", "skipped_months"])
        return Response(
            {
                "id": str(loan.id),
                "year_month": ym,
                "included": included,
                "include_in_monthly_calc": loan.include_in_monthly_calc,
                "skipped_months": loan.skipped_months,
                "detail": (
                    f"Loan payment marked included for {ym}."
                    if included
                    else f"Loan payment skipped for {ym} (not counted in this month)."
                ),
            }
        )
