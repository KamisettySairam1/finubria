"""Remove internal 'Soon' / 'Coming Soon' labels from user-facing SubscriptionPlan records."""

from django.db import migrations


def clean_soon_labels(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")
    for plan in SubscriptionPlan.objects.all():
        changed = False
        if plan.slug == "pro" and (plan.badge or "").strip().lower() in {"coming soon", "soon"}:
            plan.badge = "Best Value"
            changed = True

        new_features = []
        for feat in plan.features or []:
            if not isinstance(feat, dict):
                new_features.append(feat)
                continue
            item = dict(feat)
            if item.get("status") == "soon":
                item["status"] = "live"
                changed = True
            val = str(item.get("value") or "")
            cleaned_val = val
            if val.strip().lower() == "pro (soon)":
                cleaned_val = "Pro"
            elif val.strip().lower() in {"coming soon", "roadmap"}:
                cleaned_val = "Included" if item.get("included") else "Pro"
            if cleaned_val != val:
                item["value"] = cleaned_val
                changed = True
            new_features.append(item)

        if changed:
            plan.features = new_features
            plan.save(update_fields=["badge", "features"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0007_seed_notes_limit"),
    ]

    operations = [
        migrations.RunPython(clean_soon_labels, noop_reverse),
    ]
