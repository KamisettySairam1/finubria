"""Endpoints for CSV/Excel template download and PDF/CSV/Excel bulk transaction import."""

from __future__ import annotations

from django.db import transaction
from django.http import HttpResponse
from rest_framework import permissions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import audit_snapshot
from .importers import (
    build_csv_template,
    build_xlsx_template,
    parse_csv_upload,
    parse_pdf_upload,
    parse_xlsx_upload,
)
from .models import FinancialAuditEvent
from .serializers import FinanceTransactionSerializer

MAX_UPLOAD_BYTES = 6 * 1024 * 1024  # 6 MB


class TransactionImportTemplateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        fmt = (request.query_params.get("format") or "xlsx").strip().lower()
        currency = getattr(request.user, "preferred_currency", "INR") or "INR"
        if fmt == "csv":
            data = build_csv_template()
            resp = HttpResponse(data, content_type="text/csv; charset=utf-8")
            resp["Content-Disposition"] = 'attachment; filename="finubria-transactions-template.csv"'
            return resp
        data = build_xlsx_template(currency)
        resp = HttpResponse(
            data,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = 'attachment; filename="finubria-transactions-template.xlsx"'
        return resp


class TransactionImportPreviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        upload = request.FILES.get("file")
        if not upload:
            return Response(
                {"detail": "Please attach a CSV, Excel (.xlsx), or PDF file."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if upload.size > MAX_UPLOAD_BYTES:
            return Response(
                {"detail": "File must be smaller than 6 MB."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        filename = (upload.name or "").strip()
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        default_currency = getattr(request.user, "preferred_currency", "INR") or "INR"
        file_bytes = upload.read()

        try:
            if ext == "csv":
                result = parse_csv_upload(file_bytes, request.user, default_currency)
            elif ext in {"xlsx", "xlsm"}:
                result = parse_xlsx_upload(file_bytes, request.user, default_currency)
            elif ext == "pdf":
                result = parse_pdf_upload(file_bytes, request.user, default_currency)
            else:
                return Response(
                    {"detail": "Unsupported file type. Upload .csv, .xlsx, or .pdf."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response(
                {"detail": f"Could not read file ({type(exc).__name__}). Check formatting and try again."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        result["filename"] = filename
        return Response(result)


class TransactionImportCommitView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser]

    @transaction.atomic
    def post(self, request):
        rows = request.data.get("rows")
        if not isinstance(rows, list) or not rows:
            return Response(
                {"detail": "No rows provided to import."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(rows) > 500:
            return Response(
                {"detail": "Please import at most 500 transactions at a time."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        created = []
        errors = []
        for idx, row in enumerate(rows, start=1):
            if not isinstance(row, dict):
                errors.append({"row": idx, "detail": "Invalid row payload."})
                continue
            payload = {
                "kind": row.get("kind") or "expense",
                "amount": row.get("amount"),
                "category": (row.get("category") or "other").strip()[:64] or "other",
                "description": (row.get("description") or "").strip()[:240],
                "frequency": row.get("frequency") or "one_time",
                "recurring_months": row.get("recurring_months") or None,
                "transaction_date": row.get("transaction_date"),
            }
            serializer = FinanceTransactionSerializer(
                data=payload, context={"request": request}
            )
            if not serializer.is_valid():
                errors.append({"row": idx, "errors": serializer.errors})
                continue
            record = serializer.save(
                user=request.user,
                is_active=True,
                is_current=True,
                is_deleted=False,
            )
            snap = audit_snapshot(
                FinanceTransactionSerializer(record, context={"request": request}).data
            )
            FinancialAuditEvent.objects.create(
                user=request.user,
                transaction=record,
                action="bulk_imported",
                new_state=snap,
            )
            created.append(
                FinanceTransactionSerializer(record, context={"request": request}).data
            )

        if not created and errors:
            return Response(
                {
                    "detail": "No rows could be imported. Fix the highlighted validation errors and retry.",
                    "errors": errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {
                "created_count": len(created),
                "skipped_count": len(errors),
                "errors": errors,
                "created_transactions": created,
            },
            status=status.HTTP_201_CREATED,
        )
