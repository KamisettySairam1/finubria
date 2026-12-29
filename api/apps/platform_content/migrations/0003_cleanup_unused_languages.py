"""Keep only English (en), Hindi (hi), and Telugu (te) translations and update copy."""

from django.db import migrations


def cleanup_languages(apps, schema_editor):
    ContentTranslation = apps.get_model("platform_content", "ContentTranslation")
    FaqItem = apps.get_model("platform_content", "FaqItem")
    ReleaseNote = apps.get_model("platform_content", "ReleaseNote")
    AppInfoSection = apps.get_model("platform_content", "AppInfoSection")
    User = apps.get_model("accounts", "User")

    # Remove Tamil & Spanish translation rows
    ContentTranslation.objects.exclude(language_code__in=["en", "hi", "te"]).delete()
    # Reset any users who happened to store ta/es back to English
    User.objects.filter(preferred_language__in=["ta", "es"]).update(preferred_language="en")

    # Update copy strings mentioning 5 languages -> 3 languages (English, Hindi & Telugu)
    faq = FaqItem.objects.filter(slug="multi-currency-language").first()
    if faq:
        faq.answer = (
            "Choose your preferred language (English, Hindi, or Telugu) from the Profile menu or "
            "Account Preferences. Common UI labels switch instantaneously from local JSON packs while "
            "dynamic database content loads cached DB translations. Currency and timezone preferences apply across pages."
        )
        faq.keywords = "language hindi telugu english currency timezone i18n translate"
        faq.save(update_fields=["answer", "keywords"])

    about = AppInfoSection.objects.filter(section_key="about").first()
    if about and isinstance(about.metadata, dict):
        highlights = about.metadata.get("highlights") or []
        for h in highlights:
            if isinstance(h, dict) and "Multi-Language" in str(h.get("label", "")):
                h["value"] = "English, Hindi & Telugu"
        about.metadata["highlights"] = highlights
        about.save(update_fields=["metadata"])

    rn = ReleaseNote.objects.filter(version="v1.5.0").first()
    if rn and isinstance(rn.changes, list):
        for c in rn.changes:
            if isinstance(c, dict) and "Tamil, Spanish" in str(c.get("text", "")):
                c["text"] = (
                    "Hybrid multi-language i18n (English, Hindi, Telugu) combining instant JSON "
                    "bundles with cached DB translations."
                )
        rn.save(update_fields=["changes"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("platform_content", "0002_seed_platform_content"),
        ("accounts", "0012_user_accepted_terms_at_user_accepted_terms_version_and_more"),
    ]

    operations = [
        migrations.RunPython(cleanup_languages, noop_reverse),
    ]
