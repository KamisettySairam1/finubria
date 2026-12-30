"""Add Finance Pulse & Daily Impact Blogs (Pro-only) to SubscriptionPlan features."""

from django.db import migrations


def add_blogs_feature(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")
    mapping = {
        "free": {"label": "Finance Pulse Blogs (Inflation/Tax/GST)", "value": "Teasers only", "included": False, "status": "live"},
        "plus": {"label": "Finance Pulse Blogs (Inflation/Tax/GST)", "value": "Teasers only", "included": False, "status": "live"},
        "pro": {"label": "Finance Pulse Blogs (Inflation/Tax/GST)", "value": "Full access", "included": True, "status": "soon"},
    }
    for slug, feat in mapping.items():
        plan = SubscriptionPlan.objects.filter(slug=slug).first()
        if not plan:
            continue
        existing = [
            f for f in (plan.features or [])
            if isinstance(f, dict) and "Finance Pulse Blogs" not in str(f.get("label", ""))
        ]
        plan.features = existing + [feat]
        plan.save(update_fields=["features"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0004_seed_post_and_group_limits"),
    ]

    operations = [
        migrations.RunPython(add_blogs_feature, noop_reverse),
    ]
