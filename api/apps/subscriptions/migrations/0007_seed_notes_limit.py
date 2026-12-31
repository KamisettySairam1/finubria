"""Seed Personal Notes plan limits: Free 10, Plus 50, Pro Unlimited (0)."""

from django.db import migrations


def seed_notes_limits(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")
    specs = {
        "free": {
            "max_notes": 10,
            "feature": {
                "label": "Personal Notes (Unlimited text)",
                "value": "Up to 10 notes",
                "included": True,
                "status": "live",
            },
        },
        "plus": {
            "max_notes": 50,
            "feature": {
                "label": "Personal Notes (Unlimited text)",
                "value": "Up to 50 notes",
                "included": True,
                "status": "live",
            },
        },
        "pro": {
            "max_notes": 0,  # Unlimited
            "feature": {
                "label": "Personal Notes (Unlimited text)",
                "value": "Unlimited",
                "included": True,
                "status": "live",
            },
        },
    }

    for slug, spec in specs.items():
        plan = SubscriptionPlan.objects.filter(slug=slug).first()
        if not plan:
            continue
        plan.max_notes = spec["max_notes"]
        existing = [
            f
            for f in (plan.features or [])
            if isinstance(f, dict) and "Personal Notes" not in str(f.get("label", ""))
        ]
        plan.features = existing + [spec["feature"]]
        plan.save(update_fields=["max_notes", "features"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0006_subscriptionplan_max_notes"),
    ]

    operations = [
        migrations.RunPython(seed_notes_limits, noop_reverse),
    ]
