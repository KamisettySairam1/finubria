"""Hybrid translation helpers backed by PostgreSQL (content_translation table).

Uses Google Gemini (when GEMINI_API_KEY is configured) to translate dynamic
database text once and cache it permanently in `content_translation`, so future
language switches read locally from JSON + DB with zero latency.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request

from django.conf import settings

from .models import ContentTranslation

logger = logging.getLogger(__name__)

SUPPORTED_LANGUAGES = {
    "en": "English",
    "hi": "Hindi",
    "te": "Telugu",
}


def get_translation_map(language_code: str) -> dict[str, str]:
    """Returns flat map { 'entity_type:entity_id.field_name': translated_text }."""
    lang = (language_code or "en").strip().lower()[:12]
    if lang == "en":
        return {}
    rows = ContentTranslation.objects.filter(language_code=lang).values_list(
        "entity_type", "entity_id", "field_name", "translated_text"
    )
    return {
        f"{etype}:{eid}.{fname}": text
        for etype, eid, fname, text in rows
    }


def translate_text_via_llm(text: str, target_lang: str, source_lang: str = "en") -> tuple[str, str]:
    """Translates text via Gemini when configured; falls back cleanly to source text."""
    cleaned = (text or "").strip()
    if not cleaned or target_lang == source_lang:
        return cleaned, "source"
    gemini_key = getattr(settings, "GEMINI_API_KEY", "").strip()
    if not gemini_key:
        return cleaned, "fallback"
    target_name = SUPPORTED_LANGUAGES.get(target_lang, target_lang)
    source_name = SUPPORTED_LANGUAGES.get(source_lang, source_lang)
    configured_model = getattr(settings, "GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    models = []
    for m in (configured_model, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"):
        if m and m not in models:
            models.append(m)

    payload = json.dumps(
        {
            "system_instruction": {
                "parts": [
                    {
                        "text": (
                            f"Translate the user's {source_name} text into natural, clear {target_name}. "
                            "Preserve currency symbols (₹, $, €), numbers, dates, and product name 'DhanSetu'. "
                            "Return ONLY the translated text with no quotes or explanation."
                        )
                    }
                ]
            },
            "contents": [{"role": "user", "parts": [{"text": cleaned[:2000]}]}],
            "generationConfig": {"temperature": 0.1, "maxOutputTokens": 600},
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
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            parts = ((data.get("candidates") or [{}])[0].get("content") or {}).get("parts") or []
            out = "\n".join(p.get("text", "").strip() for p in parts if isinstance(p, dict)).strip()
            if out:
                return out, f"gemini:{model.replace('gemini-', '')}"[:32]
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError) as exc:
            logger.warning("Translation model %s failed: %s", model, type(exc).__name__)
            continue
    return cleaned, "fallback"


def translate_and_store(
    *,
    entity_type: str,
    entity_id: str,
    field_name: str,
    source_text: str,
    target_language: str,
    source_language: str = "en",
) -> ContentTranslation:
    """Returns cached translation from DB, or translates once and stores it permanently."""
    lang = (target_language or "en").strip().lower()[:12]
    existing = ContentTranslation.objects.filter(
        entity_type=entity_type,
        entity_id=entity_id,
        field_name=field_name,
        language_code=lang,
    ).first()
    if existing and existing.source_text == source_text and existing.provider != "fallback":
        return existing

    translated, provider = translate_text_via_llm(source_text, lang, source_language)
    obj, _ = ContentTranslation.objects.update_or_create(
        entity_type=entity_type,
        entity_id=entity_id,
        field_name=field_name,
        language_code=lang,
        defaults={
            "source_language": source_language,
            "source_text": source_text,
            "translated_text": translated,
            "provider": provider,
        },
    )
    return obj
