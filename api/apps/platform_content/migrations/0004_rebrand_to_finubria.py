"""Forward data migration: rebrand user-facing DB content from DhanSetu to Finubria."""

from django.db import migrations


def _rename_str(value: str) -> str:
    if not value:
        return value
    # Protect any email/URL host references so live infrastructure is never broken
    tokens = {}
    for host in ("dhansetu.amplify.app", "dhansetu-jytr.onrender.com", "dhansetu.local"):
        if host in value:
            key = f"__HOST_{len(tokens)}__"
            tokens[key] = host
            value = value.replace(host, key)
    value = value.replace("DhanSetu", "Finubria")
    value = value.replace("धनसेतु", "फ़िनुब्रिया")
    value = value.replace("ధన్‌సేతు", "ఫినుబ్రియా")
    for key, host in tokens.items():
        value = value.replace(key, host)
    return value


def _rename_any(obj):
    if isinstance(obj, str):
        return _rename_str(obj)
    if isinstance(obj, list):
        return [_rename_any(item) for item in obj]
    if isinstance(obj, dict):
        return {k: _rename_any(v) for k, v in obj.items()}
    return obj


def _update_model_fields(apps, app_label: str, model_name: str, fields: list[str], reverse: bool = False):
    Model = apps.get_model(app_label, model_name)
    for row in Model.objects.all():
        changed = False
        for fname in fields:
            val = getattr(row, fname, None)
            if val is None:
                continue
            if reverse:
                new_val = _reverse_any(val)
            else:
                new_val = _rename_any(val)
            if new_val != val:
                setattr(row, fname, new_val)
                changed = True
        if changed:
            row.save(update_fields=fields)


def _reverse_any(obj):
    if isinstance(obj, str):
        return (
            obj.replace("Finubria", "DhanSetu")
            .replace("फ़िनुब्रिया", "धनसेतु")
            .replace("ఫినుబ్రియా", "ధన్‌సేతు")
        )
    if isinstance(obj, list):
        return [_reverse_any(item) for item in obj]
    if isinstance(obj, dict):
        return {k: _reverse_any(v) for k, v in obj.items()}
    return obj


def forwards(apps, schema_editor):
    targets = [
        ("features", "AppFeature", ["config"]),
        ("platform_content", "ReleaseNote", ["title", "summary", "changes"]),
        ("platform_content", "AppInfoSection", ["title", "subtitle", "sections", "metadata"]),
        ("platform_content", "FaqItem", ["question", "answer", "keywords"]),
        ("platform_content", "ContentTranslation", ["source_text", "translated_text"]),
        ("subscriptions", "SubscriptionPlan", ["name", "tagline", "features"]),
        ("blogs", "FinanceBlogPost", ["title", "teaser", "body", "wallet_impact", "action_tips", "source_name"]),
    ]
    for app_label, model_name, fields in targets:
        try:
            _update_model_fields(apps, app_label, model_name, fields, reverse=False)
        except LookupError:
            pass
    try:
        AppFeature = apps.get_model("features", "AppFeature")
        brand = AppFeature.objects.filter(feature_key="brand").first()
        if brand and isinstance(brand.config, dict) and brand.config.get("mark") == "D":
            cfg = dict(brand.config)
            cfg["mark"] = "F"
            brand.config = cfg
            brand.save(update_fields=["config"])
    except LookupError:
        pass


def backwards(apps, schema_editor):
    targets = [
        ("features", "AppFeature", ["config"]),
        ("platform_content", "ReleaseNote", ["title", "summary", "changes"]),
        ("platform_content", "AppInfoSection", ["title", "subtitle", "sections", "metadata"]),
        ("platform_content", "FaqItem", ["question", "answer", "keywords"]),
        ("platform_content", "ContentTranslation", ["source_text", "translated_text"]),
        ("subscriptions", "SubscriptionPlan", ["name", "tagline", "features"]),
        ("blogs", "FinanceBlogPost", ["title", "teaser", "body", "wallet_impact", "action_tips", "source_name"]),
    ]
    for app_label, model_name, fields in targets:
        try:
            _update_model_fields(apps, app_label, model_name, fields, reverse=True)
        except LookupError:
            pass


class Migration(migrations.Migration):
    dependencies = [
        ("platform_content", "0003_cleanup_unused_languages"),
        ("features", "0001_initial"),
        ("subscriptions", "0005_seed_blogs_feature"),
        ("blogs", "0002_seed_blogs"),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
