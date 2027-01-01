"""Update seeded AppFeature rows: KYC gate 90% -> 80% and AI subtitle 'engine' -> 'Gemini AI model'."""

from django.db import migrations


def update_feature_configs(apps, schema_editor):
    AppFeature = apps.get_model("features", "AppFeature")
    kyc = AppFeature.objects.filter(feature_key="kyc_verification").first()
    if kyc and isinstance(kyc.config, dict):
        cfg = dict(kyc.config)
        cfg["min_completion_pct"] = 80
        kyc.config = cfg
        kyc.save(update_fields=["config", "updated_at"])

    ai = AppFeature.objects.filter(feature_key="ai_assistant").first()
    if ai and isinstance(ai.config, dict):
        cfg = dict(ai.config)
        if "engine" in str(cfg.get("subtitle", "")).lower():
            cfg["subtitle"] = "Live Gemini AI model + investment monitor"
        ai.config = cfg
        ai.save(update_fields=["config", "updated_at"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("features", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(update_feature_configs, noop_reverse),
    ]
