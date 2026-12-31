"""Bulk transaction template generation & smart parser for CSV, Excel (.xlsx), and PDF.

Supports:
  - Ready-to-fill CSV and formatted Excel (.xlsx) templates with dropdown validation
  - Flexible bank CSV/Excel exports (single `amount` OR separate `debit`/`credit` columns)
  - Indian bank & EMI statement PDFs (SBI, HDFC, ICICI, Axis, Kotak, generic schedules)
  - Optional Gemini structured extraction fallback for unusual PDF layouts
  - Per-row validation, auto-categorization, recurring duration parsing, and duplicate checks
"""

from __future__ import annotations

import csv
import io
import json
import logging
import re
import urllib.error
import urllib.request
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.conf import settings

from .models import FinanceTransaction

logger = logging.getLogger(__name__)

VALID_KINDS = {choice for choice, _ in FinanceTransaction.Kind.choices}
VALID_FREQUENCIES = {choice for choice, _ in FinanceTransaction.Frequency.choices}

TEMPLATE_HEADERS = [
    "date",
    "type",
    "amount",
    "category",
    "description",
    "frequency",
    "recurring_months",
    "currency",
]

TEMPLATE_SAMPLE_ROWS = [
    ["2026-12-01", "income", "65000", "salary", "Monthly Salary Credit", "one_time", "", "INR"],
    ["2026-12-05", "expense", "15000", "loan-emi", "Car Loan EMI - HDFC", "monthly", "60", "INR"],
    ["2026-12-07", "expense", "18000", "housing", "House Rent", "monthly", "12", "INR"],
    ["2026-12-10", "expense", "3250", "food", "Supermarket Groceries", "one_time", "", "INR"],
    ["2026-12-15", "savings", "5000", "mutual-funds", "Monthly SIP - Nifty 50", "monthly", "36", "INR"],
]

# Flexible header alias lookup so users can upload either our template OR bank exports
HEADER_ALIASES = {
    "date": {"date", "txn date", "transaction date", "txndate", "value date", "valuedate", "due date", "emi date", "payment date"},
    "type": {"type", "kind", "txn type", "transaction type", "dr/cr", "drcr"},
    "amount": {"amount", "amt", "emi amount", "emi", "total amount", "value", "transaction amount", "installment"},
    "debit": {"debit", "withdrawal", "withdrawal amt", "withdrawal amount", "dr", "paid out", "debit amount"},
    "credit": {"credit", "deposit", "deposit amt", "deposit amount", "cr", "paid in", "credit amount"},
    "category": {"category", "cat", "tag", "group"},
    "description": {"description", "narration", "particulars", "remarks", "details", "note", "memo", "merchant", "title"},
    "frequency": {"frequency", "repeat", "recurring", "schedule", "period"},
    "recurring_months": {"recurring_months", "recurring months", "months", "tenure", "duration", "duration_months", "emi months", "installments"},
    "currency": {"currency", "curr", "ccy"},
}

DATE_FORMATS = (
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%d.%m.%Y",
    "%d/%m/%y",
    "%d-%m-%y",
    "%d-%b-%Y",
    "%d %b %Y",
    "%d-%b-%y",
    "%d %b %y",
    "%d-%B-%Y",
    "%d %B %Y",
    "%b %d, %Y",
    "%m/%d/%Y",
)

# Regex patterns for PDF statement & EMI schedule lines
PDF_DATE_RE = re.compile(
    r"(?P<date>"
    r"\d{4}-\d{2}-\d{2}"
    r"|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}"
    r"|\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-]\d{2,4}"
    r")"
)
PDF_AMOUNT_RE = re.compile(
    r"(?:₹|Rs\.?|INR)?\s*(?P<num>\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2}))\s*(?P<tag>Cr|Dr|CR|DR|credit|debit)?\b"
)


def build_csv_template() -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(TEMPLATE_HEADERS)
    writer.writerows(TEMPLATE_SAMPLE_ROWS)
    return buf.getvalue().encode("utf-8-sig")


def build_xlsx_template(default_currency: str = "INR") -> bytes:
    import openpyxl
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Transactions"

    header_fill = PatternFill(start_color="0F203D", end_color="0F203D", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)

    ws.append(TEMPLATE_HEADERS)
    for col_idx in range(1, len(TEMPLATE_HEADERS) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for row in TEMPLATE_SAMPLE_ROWS:
        out = list(row)
        out[7] = default_currency or "INR"
        ws.append(out)

    # Dropdown data validations so Excel guides users cleanly
    kind_dv = DataValidation(
        type="list",
        formula1='"income,expense,transfer,lent,borrowed,repayment,savings"',
        allow_blank=False,
    )
    freq_dv = DataValidation(
        type="list",
        formula1='"one_time,daily,monthly,annually"',
        allow_blank=True,
    )
    ws.add_data_validation(kind_dv)
    ws.add_data_validation(freq_dv)
    kind_dv.add("B2:B500")
    freq_dv.add("F2:F500")

    widths = [14, 14, 14, 18, 34, 14, 18, 11]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = w
    ws.freeze_panes = "A2"

    # Instructions sheet
    info = wb.create_sheet("Instructions")
    info.append(["Column", "Required?", "Accepted Values / Notes"])
    instructions = [
        ["date", "Yes", "YYYY-MM-DD (e.g. 2026-12-15) or DD/MM/YYYY"],
        ["type", "Yes", "income, expense, transfer, lent, borrowed, repayment, savings"],
        ["amount", "Yes", "Positive number (e.g. 15000 or 15000.50). Commas allowed."],
        ["category", "Optional", "e.g. salary, loan-emi, housing, food, travel, mutual-funds"],
        ["description", "Yes", "Short label (max 240 chars), e.g. SBI Home Loan EMI"],
        ["frequency", "Optional", "one_time (default), daily, monthly, annually"],
        ["recurring_months", "Optional", "For monthly items: number of months (1–600). Blank = ongoing."],
        ["currency", "Optional", "3-letter code (defaults to your account preference, e.g. INR)"],
    ]
    for r in instructions:
        info.append(r)
    for col_idx in range(1, 4):
        c = info.cell(row=1, column=col_idx)
        c.fill = header_fill
        c.font = header_font
    info.column_dimensions["A"].width = 20
    info.column_dimensions["B"].width = 12
    info.column_dimensions["C"].width = 62

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _parse_date(raw) -> str | None:
    if isinstance(raw, datetime):
        return raw.date().isoformat()
    if isinstance(raw, date):
        return raw.isoformat()
    text = str(raw or "").strip()
    if not text:
        return None
    # Strip trailing time if present
    text = re.split(r"[T\s]+\d{1,2}:\d{2}", text)[0].strip()
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _parse_amount(raw) -> tuple[Decimal | None, str]:
    """Parses amount and optional dr/cr indicator."""
    if raw is None or raw == "":
        return None, ""
    if isinstance(raw, (int, float, Decimal)):
        try:
            val = Decimal(str(raw)).quantize(Decimal("0.01"))
            return (val, "") if val > 0 else (None, "")
        except InvalidOperation:
            return None, ""

    text = str(raw).strip()
    if not text or text in {"-", "--", "N/A", "nil", "NIL"}:
        return None, ""
    hint = ""
    low = text.lower()
    if re.search(r"\b(cr|credit)\b", low):
        hint = "credit"
    elif re.search(r"\b(dr|debit)\b", low):
        hint = "debit"

    cleaned = re.sub(r"[^0-9.\-]", "", text)
    if not cleaned or cleaned in {"-", "."}:
        return None, hint
    try:
        val = Decimal(cleaned).quantize(Decimal("0.01"))
        if val < 0:
            val = abs(val)
            hint = hint or "debit"
        return (val if val > 0 else None), hint
    except InvalidOperation:
        return None, hint


def _infer_kind_and_category(description: str, amount_hint: str = "", explicit_type: str = "") -> tuple[str, str, str]:
    """Smart classification for bank/EMI rows -> (kind, category, frequency)."""
    exp_low = (explicit_type or "").strip().lower().replace(" ", "_").replace("-", "_")
    if exp_low in VALID_KINDS:
        kind = exp_low
    elif exp_low in {"dr", "debit", "withdrawal"}:
        kind = "expense"
    elif exp_low in {"cr", "credit", "deposit"}:
        kind = "income"
    elif amount_hint == "credit":
        kind = "income"
    else:
        kind = "expense"

    d_low = (description or "").lower()
    category = "other"
    frequency = "one_time"

    if any(k in d_low for k in ("emi", "installment", "instalment", "loan", "equated monthly")):
        category = "loan-emi"
        if kind not in {"income", "repayment"}:
            kind = "expense"
        if any(k in d_low for k in ("emi", "instalment", "installment")):
            frequency = "monthly"
    elif any(k in d_low for k in ("salary", "sal ", "payroll", "stipend", "bonus")):
        category = "salary"
        kind = "income"
    elif any(k in d_low for k in ("sip", "mutual fund", "ppf", "nps", "fixed deposit", "rd ")):
        category = "savings"
        if not exp_low:
            kind = "savings"
    elif any(k in d_low for k in ("rent", "lease", "maintenance", "flat ", "apartment")):
        category = "housing"
    elif any(k in d_low for k in ("swiggy", "zomato", "grocery", "dmart", "bigbasket", "blinkit", "restaurant", "food")):
        category = "food"
    elif any(k in d_low for k in ("uber", "ola", "petrol", "diesel", "fuel", "metro", "irctc", "fastag", "flight")):
        category = "transport"
    elif any(k in d_low for k in ("hospital", "pharmacy", "apollo", "medplus", "doctor", "health", "insurance")):
        category = "health"
    elif any(k in d_low for k in ("electricity", "bescom", "airtel", "jio", "broadband", "bill", "recharge", "gas")):
        category = "bills-utilities"
    elif any(k in d_low for k in ("interest", "dividend", "cashback", "refund")):
        if amount_hint == "credit" or kind == "income":
            category = "other"
            kind = "income"
    elif any(k in d_low for k in ("amazon", "flipkart", "myntra", "shopping", "upi")):
        category = "daily-spending"

    return kind, category, frequency


def _map_headers(raw_headers: list[str]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for idx, header in enumerate(raw_headers):
        norm = re.sub(r"\s+", " ", str(header or "").strip().lower().replace("_", " "))
        for canonical, aliases in HEADER_ALIASES.items():
            if norm in aliases and canonical not in mapping:
                mapping[canonical] = idx
                break
    return mapping


def _build_existing_fingerprint_set(user) -> set[tuple[str, str, str]]:
    rows = FinanceTransaction.objects.filter(
        user=user,
        is_deleted=False,
        is_active=True,
        is_current=True,
    ).values_list("transaction_date", "amount", "description")
    return {
        (d.isoformat(), f"{a:.2f}", (desc or "").strip().lower()[:60])
        for d, a, desc in rows
    }


def _validate_and_shape_row(
    row_number: int,
    raw: dict,
    default_currency: str,
    existing_fps: set[tuple[str, str, str]],
) -> dict:
    errors: list[str] = []
    warnings: list[str] = []

    tx_date = _parse_date(raw.get("date"))
    if not tx_date:
        errors.append("Missing or invalid date (use YYYY-MM-DD or DD/MM/YYYY).")

    amt_val, amt_hint = _parse_amount(raw.get("amount"))
    if amt_val is None:
        errors.append("Amount must be a positive number.")

    description = re.sub(r"\s+", " ", str(raw.get("description") or "").strip())[:240]
    if not description:
        errors.append("Description is required.")

    inferred_kind, inferred_cat, inferred_freq = _infer_kind_and_category(
        description,
        amt_hint or str(raw.get("amount_hint") or ""),
        str(raw.get("type") or ""),
    )
    raw_kind = str(raw.get("type") or "").strip().lower().replace(" ", "_").replace("-", "_")
    if raw_kind and raw_kind not in VALID_KINDS and raw_kind not in {"dr", "debit", "cr", "credit", "withdrawal", "deposit"}:
        warnings.append(f"Unknown type '{raw_kind}' — defaulted to '{inferred_kind}'.")
    kind = inferred_kind

    category = str(raw.get("category") or "").strip().lower()[:64] or inferred_cat

    raw_freq = str(raw.get("frequency") or "").strip().lower().replace(" ", "_").replace("-", "_")
    if raw_freq in VALID_FREQUENCIES:
        frequency = raw_freq
    elif raw_freq in {"recurring", "every_month", "emi"}:
        frequency = "monthly"
    elif raw_freq:
        warnings.append(f"Unknown frequency '{raw_freq}' — defaulted to '{inferred_freq}'.")
        frequency = inferred_freq
    else:
        frequency = inferred_freq

    recurring_months: int | None = None
    raw_months = str(raw.get("recurring_months") or "").strip()
    if raw_months:
        try:
            m_val = int(float(raw_months))
            if 1 <= m_val <= 600:
                recurring_months = m_val
                frequency = "monthly"
            else:
                errors.append("recurring_months must be between 1 and 600.")
        except ValueError:
            errors.append(f"Invalid recurring_months value '{raw_months}'.")

    currency = str(raw.get("currency") or default_currency or "INR").strip().upper()[:3] or "INR"

    is_duplicate = False
    if tx_date and amt_val is not None and description:
        fp = (tx_date, f"{amt_val:.2f}", description.lower()[:60])
        if fp in existing_fps:
            is_duplicate = True
            warnings.append("Looks like a duplicate of an existing transaction.")

    status = "error" if errors else ("warning" if warnings else "valid")
    return {
        "row_number": row_number,
        "include": not errors and not is_duplicate,
        "status": status,
        "is_duplicate": is_duplicate,
        "errors": errors,
        "warnings": warnings,
        "transaction_date": tx_date or "",
        "kind": kind,
        "amount": f"{amt_val:.2f}" if amt_val is not None else "",
        "category": category,
        "description": description,
        "frequency": frequency,
        "recurring_months": recurring_months,
        "currency": currency,
    }


def _extract_tabular_rows(headers: list[str], body_rows: list[list]) -> list[dict]:
    mapping = _map_headers(headers)
    parsed: list[dict] = []
    for row in body_rows:
        if not row or all(str(c or "").strip() == "" for c in row):
            continue

        def get_col(name: str):
            idx = mapping.get(name)
            return row[idx] if idx is not None and idx < len(row) else ""

        amount = get_col("amount")
        amount_hint = ""
        if str(amount or "").strip() == "" and ("debit" in mapping or "credit" in mapping):
            dr_val, _ = _parse_amount(get_col("debit"))
            cr_val, _ = _parse_amount(get_col("credit"))
            if dr_val is not None:
                amount = dr_val
                amount_hint = "debit"
            elif cr_val is not None:
                amount = cr_val
                amount_hint = "credit"

        parsed.append(
            {
                "date": get_col("date"),
                "type": get_col("type"),
                "amount": amount,
                "amount_hint": amount_hint,
                "category": get_col("category"),
                "description": get_col("description"),
                "frequency": get_col("frequency"),
                "recurring_months": get_col("recurring_months"),
                "currency": get_col("currency"),
            }
        )
    return parsed


def parse_csv_upload(file_bytes: bytes, user, default_currency: str = "INR") -> dict:
    try:
        text = file_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = file_bytes.decode("latin-1", errors="replace")

    reader = csv.reader(io.StringIO(text))
    all_rows = [r for r in reader if any(str(c or "").strip() for c in r)]
    if len(all_rows) < 2:
        raise ValueError("CSV file must include a header row and at least one transaction row.")

    raw_rows = _extract_tabular_rows(all_rows[0], all_rows[1:])[:500]
    existing_fps = _build_existing_fingerprint_set(user)
    rows = [
        _validate_and_shape_row(i + 2, r, default_currency, existing_fps)
        for i, r in enumerate(raw_rows)
    ]
    return _summarize_result("csv", rows, f"Parsed {len(rows)} row(s) from CSV.")


def parse_xlsx_upload(file_bytes: bytes, user, default_currency: str = "INR") -> dict:
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
    # Pick first sheet that is not named "Instructions"
    sheet_name = next(
        (name for name in wb.sheetnames if name.strip().lower() != "instructions"),
        wb.sheetnames[0],
    )
    ws = wb[sheet_name]
    all_rows = [list(r) for r in ws.iter_rows(values_only=True) if r and any(str(c or "").strip() for c in r)]
    wb.close()
    if len(all_rows) < 2:
        raise ValueError("Excel sheet must include a header row and at least one transaction row.")

    raw_rows = _extract_tabular_rows([str(h or "") for h in all_rows[0]], all_rows[1:])[:500]
    existing_fps = _build_existing_fingerprint_set(user)
    rows = [
        _validate_and_shape_row(i + 2, r, default_currency, existing_fps)
        for i, r in enumerate(raw_rows)
    ]
    return _summarize_result("xlsx", rows, f"Parsed {len(rows)} row(s) from Excel sheet '{sheet_name}'.")


def _extract_pdf_rows_regex(full_text: str) -> list[dict]:
    """Extracts bank statement / SBI EMI schedule rows from plain PDF text."""
    results: list[dict] = []
    skip_words = (
        "opening balance",
        "closing balance",
        "statement period",
        "account summary",
        "total debit",
        "total credit",
        "brought forward",
        "carried forward",
        "page ",
    )

    for line in full_text.splitlines():
        clean = re.sub(r"\s+", " ", line).strip()
        if len(clean) < 10:
            continue
        low = clean.lower()
        if any(sw in low for sw in skip_words):
            continue

        dm = PDF_DATE_RE.search(clean)
        if not dm:
            continue
        parsed_date = _parse_date(dm.group("date"))
        if not parsed_date:
            continue

        # Find all amount candidates AFTER the date
        after_date = clean[dm.end():]
        # Strip a second value date if bank PDF prints "Txn Date | Value Date"
        second_dm = PDF_DATE_RE.match(after_date.strip())
        if second_dm:
            after_date = after_date.strip()[second_dm.end():]

        amounts = list(PDF_AMOUNT_RE.finditer(after_date))
        # Filter out pure small integers (e.g. installment numbers like "1", "12") when decimals/commas exist
        money_matches = [
            m for m in amounts
            if ("," in m.group("num") or "." in m.group("num") or m.group("tag") or len(m.group("num")) >= 3)
        ]
        if not money_matches:
            continue

        # In SBI/HDFC statements, often last number is running balance and previous is txn amount.
        # In EMI schedules, typically: InstallmentNo | Date | EMI | Principal | Interest | Balance.
        is_emi_schedule = any(k in low for k in ("emi", "principal", "interest", "installment", "instalment"))
        if is_emi_schedule and len(money_matches) >= 2:
            chosen = money_matches[0]
        elif len(money_matches) >= 2:
            # Prefer debit/credit tagged amount before running balance
            tagged = [m for m in money_matches[:-1] if m.group("tag")]
            chosen = tagged[-1] if tagged else money_matches[-2]
        else:
            chosen = money_matches[0]

        amt_str = chosen.group("num").replace(",", "").replace(" ", "")
        tag = (chosen.group("tag") or "").lower()
        amt_hint = "credit" if tag in {"cr", "credit"} else ("debit" if tag in {"dr", "debit"} else "")

        # Build clean description removing the chosen amount / trailing balance
        desc_part = after_date[: chosen.start()].strip(" -|:\t")
        if not desc_part:
            desc_part = "EMI Installment" if is_emi_schedule else "Statement Transaction"
        if re.fullmatch(r"\d+", desc_part) and is_emi_schedule:
            desc_part = f"Loan EMI Installment #{desc_part}"

        results.append(
            {
                "date": parsed_date,
                "amount": amt_str,
                "amount_hint": amt_hint,
                "description": desc_part[:240],
                "type": "",
                "category": "",
                "frequency": "monthly" if is_emi_schedule else "",
                "recurring_months": "",
            }
        )
        if len(results) >= 300:
            break
    return results


def _extract_pdf_rows_gemini(full_text: str) -> list[dict]:
    """Optional Gemini fallback when a PDF statement uses an unusual multi-column layout."""
    gemini_key = getattr(settings, "GEMINI_API_KEY", "").strip()
    if not gemini_key or not full_text.strip():
        return []
    configured_model = getattr(settings, "GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    models = [m for m in (configured_model, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite") if m]
    prompt = (
        "Extract ONLY actual financial transactions or EMI installment rows from this statement text. "
        "Ignore opening/closing balances, headers, and footers. Return ONLY a JSON array of objects "
        "with keys: date (YYYY-MM-DD), type (income|expense|repayment|savings), amount (number), "
        "category (short slug like loan-emi, salary, food, housing, bills-utilities, other), "
        "description (concise string), frequency (one_time|monthly).\n\nSTATEMENT TEXT:\n"
        + full_text[:14000]
    )
    payload = json.dumps(
        {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.0, "maxOutputTokens": 4096},
        }
    ).encode("utf-8")

    for model in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json", "x-goog-api-key": gemini_key},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=18) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
            raw_out = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
            raw_out = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_out).strip()
            parsed = json.loads(raw_out)
            if isinstance(parsed, list):
                return [x for x in parsed if isinstance(x, dict)][:300]
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError) as exc:
            logger.warning("PDF Gemini extraction failed on %s: %s", model, type(exc).__name__)
    return []


def parse_pdf_upload(file_bytes: bytes, user, default_currency: str = "INR") -> dict:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(file_bytes))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception:
            raise ValueError("This PDF is password-protected. Please unlock it before uploading.")

    pages_text = []
    for page in reader.pages[:40]:
        try:
            pages_text.append(page.extract_text() or "")
        except Exception:
            continue
    full_text = "\n".join(pages_text).strip()
    if not full_text:
        raise ValueError(
            "Could not extract readable text from this PDF (it may be a scanned image). "
            "Try exporting a digital statement PDF, CSV, or Excel file."
        )

    parser_used = "PDF statement parser"
    raw_rows = _extract_pdf_rows_regex(full_text)
    if not raw_rows:
        raw_rows = _extract_pdf_rows_gemini(full_text)
        if raw_rows:
            parser_used = "AI-assisted PDF reader (Gemini)"

    if not raw_rows:
        raise ValueError(
            "No transaction or EMI rows were detected in this PDF. "
            "Please download the CSV/Excel template, fill it in, and upload."
        )

    existing_fps = _build_existing_fingerprint_set(user)
    rows = [
        _validate_and_shape_row(i + 1, r, default_currency, existing_fps)
        for i, r in enumerate(raw_rows)
    ]
    return _summarize_result(
        "pdf",
        rows,
        f"Read {len(reader.pages)} page(s) via {parser_used} — please review rows before importing.",
    )


def _summarize_result(source_type: str, rows: list[dict], note: str) -> dict:
    valid_count = sum(1 for r in rows if not r["errors"])
    error_count = sum(1 for r in rows if r["errors"])
    duplicate_count = sum(1 for r in rows if r["is_duplicate"])
    return {
        "source_type": source_type,
        "total_rows": len(rows),
        "valid_count": valid_count,
        "error_count": error_count,
        "duplicate_count": duplicate_count,
        "parser_note": note,
        "rows": rows,
    }
