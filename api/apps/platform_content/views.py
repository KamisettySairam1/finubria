from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.features.models import AppFeature
from apps.finance.models import FinanceTransaction
from apps.loans.models import Loan
from apps.notes.models import Note
from apps.reminders.models import Reminder
from .models import AppInfoSection, FaqItem, ReleaseNote
from .translations import (
    SUPPORTED_LANGUAGES,
    get_translation_map,
    translate_and_store,
)


def _apply_tr(tr_map: dict[str, str], entity_type: str, entity_id: str, field_name: str, fallback: str) -> str:
    return tr_map.get(f"{entity_type}:{entity_id}.{field_name}", fallback)


class ReleaseNotesView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        lang = (request.query_params.get("lang") or "en").strip().lower()[:12]
        tr_map = get_translation_map(lang)
        notes = ReleaseNote.objects.filter(is_published=True).order_by(
            "-is_latest", "sort_order", "-released_at"
        )
        data = [
            {
                "id": str(note.id),
                "version": note.version,
                "title": _apply_tr(tr_map, "release_note", note.version, "title", note.title),
                "summary": _apply_tr(tr_map, "release_note", note.version, "summary", note.summary),
                "changes": note.changes or [],
                "released_at": note.released_at.isoformat(),
                "is_latest": note.is_latest,
            }
            for note in notes
        ]
        return Response({"results": data, "latest_version": data[0]["version"] if data else None})


class InfoSectionView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, section_key: str):
        key = (section_key or "").strip().lower()
        lang = (request.query_params.get("lang") or "en").strip().lower()[:12]
        section = AppInfoSection.objects.filter(section_key=key, is_published=True).first()
        if not section:
            return Response(
                {"detail": f"Content section '{key}' was not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        tr_map = get_translation_map(lang)
        accepted_version = ""
        accepted_at = None
        if request.user and request.user.is_authenticated:
            accepted_version = getattr(request.user, "accepted_terms_version", "") or ""
            ts = getattr(request.user, "accepted_terms_at", None)
            accepted_at = ts.isoformat() if ts else None

        return Response(
            {
                "section_key": section.section_key,
                "version": section.version,
                "title": _apply_tr(tr_map, "app_info", section.section_key, "title", section.title),
                "subtitle": _apply_tr(tr_map, "app_info", section.section_key, "subtitle", section.subtitle),
                "sections": section.sections or [],
                "metadata": section.metadata or {},
                "effective_date": section.effective_date.isoformat() if section.effective_date else None,
                "updated_at": section.updated_at.isoformat(),
                "accepted_by_user": bool(key == "terms" and accepted_version == section.version),
                "accepted_version": accepted_version if key == "terms" else "",
                "accepted_at": accepted_at if key == "terms" else None,
            }
        )


class AcceptTermsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        terms = AppInfoSection.objects.filter(section_key="terms", is_published=True).first()
        if not terms:
            return Response(
                {"detail": "Terms & Conditions record is missing."},
                status=status.HTTP_404_NOT_FOUND,
            )
        user = request.user
        user.accepted_terms_version = terms.version
        user.accepted_terms_at = timezone.now()
        user.save(update_fields=["accepted_terms_version", "accepted_terms_at"])
        return Response(
            {
                "accepted": True,
                "version": terms.version,
                "accepted_at": user.accepted_terms_at.isoformat(),
                "detail": f"Accepted Terms & Conditions v{terms.version}.",
            }
        )


class FaqListView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        lang = (request.query_params.get("lang") or "en").strip().lower()[:12]
        category = (request.query_params.get("category") or "").strip()
        tr_map = get_translation_map(lang)
        qs = FaqItem.objects.filter(is_published=True)
        if category and category.lower() != "all":
            qs = qs.filter(category__iexact=category)
        items = [
            {
                "id": str(item.id),
                "slug": item.slug,
                "category": item.category,
                "question": _apply_tr(tr_map, "faq", item.slug, "question", item.question),
                "answer": _apply_tr(tr_map, "faq", item.slug, "answer", item.answer),
                "icon": item.icon or "❓",
                "keywords": item.keywords,
            }
            for item in qs
        ]
        categories = sorted({item["category"] for item in items}) if not category else sorted(
            FaqItem.objects.filter(is_published=True).values_list("category", flat=True).distinct()
        )
        return Response({"results": items, "categories": categories})


class TranslationBundleView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        lang = (request.query_params.get("lang") or "en").strip().lower()[:12]
        if lang not in SUPPORTED_LANGUAGES:
            lang = "en"
        return Response(
            {
                "language": lang,
                "supported_languages": [
                    {"code": code, "name": name} for code, name in SUPPORTED_LANGUAGES.items()
                ],
                "translations": get_translation_map(lang),
            }
        )


class TranslateDynamicView(APIView):
    """Translates & stores dynamic DB content (e.g. a user post/FAQ) on demand."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        entity_type = (request.data.get("entity_type") or "").strip()[:48]
        entity_id = (request.data.get("entity_id") or "").strip()[:80]
        field_name = (request.data.get("field_name") or "text").strip()[:64]
        source_text = (request.data.get("source_text") or "").strip()
        target_language = (request.data.get("target_language") or "en").strip().lower()[:12]
        source_language = (request.data.get("source_language") or "en").strip().lower()[:12]

        if not entity_type or not entity_id or not source_text:
            return Response(
                {"detail": "entity_type, entity_id, and source_text are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if target_language not in SUPPORTED_LANGUAGES:
            return Response(
                {"detail": f"Unsupported language '{target_language}'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        record = translate_and_store(
            entity_type=entity_type,
            entity_id=entity_id,
            field_name=field_name,
            source_text=source_text,
            target_language=target_language,
            source_language=source_language,
        )
        return Response(
            {
                "key": f"{record.entity_type}:{record.entity_id}.{record.field_name}",
                "language": record.language_code,
                "translated_text": record.translated_text,
                "provider": record.provider,
            }
        )


class GlobalSearchView(APIView):
    """Airtel-app-style global search returning categorized matches across DB
    FAQs, Release Notes, About/Terms, Features, AND the user's own financial records.
    """

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        query = (request.query_params.get("q") or "").strip()
        lang = (request.query_params.get("lang") or "en").strip().lower()[:12]
        if len(query) < 2:
            return Response({"results": [], "query": query})

        tr_map = get_translation_map(lang)
        results: list[dict] = []

        # 1. FAQs from DB
        faqs = FaqItem.objects.filter(is_published=True).filter(
            Q(question__icontains=query)
            | Q(answer__icontains=query)
            | Q(category__icontains=query)
            | Q(keywords__icontains=query)
        )[:6]
        for faq in faqs:
            results.append(
                {
                    "id": f"faq-{faq.slug}",
                    "category": "FAQs",
                    "icon": faq.icon or "❓",
                    "title": _apply_tr(tr_map, "faq", faq.slug, "question", faq.question),
                    "snippet": _apply_tr(tr_map, "faq", faq.slug, "answer", faq.answer)[:110],
                    "action_type": "modal",
                    "target": "faqs",
                    "highlight": faq.slug,
                }
            )

        # 2. Release Notes from DB
        notes = ReleaseNote.objects.filter(is_published=True).filter(
            Q(version__icontains=query)
            | Q(title__icontains=query)
            | Q(summary__icontains=query)
        )[:4]
        for note in notes:
            results.append(
                {
                    "id": f"rn-{note.version}",
                    "category": "Release Notes",
                    "icon": "🆕",
                    "title": f"{note.version} — {note.title}",
                    "snippet": note.summary[:110],
                    "action_type": "modal",
                    "target": "release_notes",
                    "highlight": note.version,
                }
            )

        # 3. About & Terms from DB
        info_pages = AppInfoSection.objects.filter(is_published=True).filter(
            Q(title__icontains=query) | Q(subtitle__icontains=query) | Q(section_key__icontains=query)
        )[:3]
        for info in info_pages:
            results.append(
                {
                    "id": f"info-{info.section_key}",
                    "category": "App Info",
                    "icon": "ℹ" if info.section_key == "about" else "📜",
                    "title": info.title,
                    "snippet": info.subtitle[:110],
                    "action_type": "modal",
                    "target": info.section_key,
                }
            )

        # 4. Feature flags / Modules from DB
        features = AppFeature.objects.filter(is_enabled=True)[:30]
        q_low = query.lower()
        for feat in features:
            cfg = feat.config if isinstance(feat.config, dict) else {}
            name = str(cfg.get("display_name") or feat.feature_key)
            desc = str(cfg.get("description") or "")
            route = str(cfg.get("route") or "")
            if route and (q_low in name.lower() or q_low in desc.lower() or q_low in feat.feature_key.lower()):
                results.append(
                    {
                        "id": f"feat-{feat.feature_key}",
                        "category": "Pages & Modules",
                        "icon": str(cfg.get("icon") or "◈"),
                        "title": name,
                        "snippet": desc[:100] or f"Go to {route}",
                        "action_type": "route",
                        "target": route,
                    }
                )

        # 5. User's own Transactions
        txs = FinanceTransaction.objects.filter(
            Q(user=request.user) | Q(counterparty_user=request.user),
            is_deleted=False,
            is_current=True,
        ).filter(
            Q(description__icontains=query)
            | Q(category__icontains=query)
            | Q(display_id__icontains=query)
        )[:5]
        for tx in txs:
            results.append(
                {
                    "id": f"tx-{tx.id}",
                    "category": "Transactions",
                    "icon": "₹",
                    "title": tx.description,
                    "snippet": f"{tx.display_id or tx.kind} · {tx.category} · {tx.amount} ({tx.transaction_date})",
                    "action_type": "route",
                    "target": "/transactions",
                }
            )

        # 6. User's own Loans
        loans = Loan.objects.filter(
            user=request.user, is_deleted=False, is_current=True
        ).filter(
            Q(counterparty_name__icontains=query)
            | Q(lender_institution__icontains=query)
            | Q(reference__icontains=query)
            | Q(loan_category__icontains=query)
        )[:5]
        for loan in loans:
            results.append(
                {
                    "id": f"loan-{loan.id}",
                    "category": "Loans",
                    "icon": "▤",
                    "title": f"{loan.counterparty_name} ({loan.reference})",
                    "snippet": f"{loan.direction} · Outstanding {loan.outstanding}",
                    "action_type": "route",
                    "target": "/loans",
                }
            )

        # 7. User's own Reminders
        reminders = Reminder.objects.filter(
            user=request.user, is_deleted=False, is_current=True
        ).filter(Q(title__icontains=query) | Q(notes__icontains=query))[:5]
        for rem in reminders:
            results.append(
                {
                    "id": f"rem-{rem.id}",
                    "category": "Reminders",
                    "icon": "◷",
                    "title": rem.title,
                    "snippet": f"{rem.status} · Due {rem.due_at.strftime('%Y-%m-%d')}",
                    "action_type": "route",
                    "target": "/reminders",
                }
            )

        # 8. User's own Personal Notes
        user_notes = Note.objects.filter(
            user=request.user, is_deleted=False
        ).filter(Q(title__icontains=query) | Q(body__icontains=query))[:5]
        for un in user_notes:
            snippet_src = (un.body or "").strip().replace("\n", " ")
            results.append(
                {
                    "id": f"note-{un.id}",
                    "category": "Notes",
                    "icon": "📝",
                    "title": (un.title or snippet_src[:50] or "Untitled note"),
                    "snippet": snippet_src[:110] or "Open in Notes",
                    "action_type": "route",
                    "target": "/notes",
                }
            )

        return Response({"results": results, "query": query})
