"""Set Community posting quotas (Free 5/mo, Plus 50/mo, Pro Unlimited) and future Group limits."""

from django.db import migrations


def update_limits(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")

    specs = {
        "free": {
            "max_monthly_posts": 5,
            "max_groups": 2,
            "extra_features": [
                {"label": "Community Posting (Like/Dislike/Comment)", "value": "Up to 5 / month", "included": True, "status": "live"},
                {"label": "Shared Groups (Beta open · future cap)", "value": "2 groups (future)", "included": True, "status": "live"},
            ],
        },
        "plus": {
            "max_monthly_posts": 50,
            "max_groups": 5,
            "extra_features": [
                {"label": "Community Posting (Like/Dislike/Comment)", "value": "Up to 50 / month", "included": True, "status": "live"},
                {"label": "Shared Groups (Beta open · future cap)", "value": "5 groups (future)", "included": True, "status": "live"},
            ],
        },
        "pro": {
            "max_monthly_posts": 0,  # Unlimited
            "max_groups": 0,  # Unlimited
            "extra_features": [
                {"label": "Community Posting (Like/Dislike/Comment)", "value": "Unlimited", "included": True, "status": "live"},
                {"label": "Shared Groups (Beta open · future cap)", "value": "Unlimited (future)", "included": True, "status": "live"},
            ],
        },
    }

    for slug, spec in specs.items():
        plan = SubscriptionPlan.objects.filter(slug=slug).first()
        if not plan:
            continue
        plan.max_monthly_posts = spec["max_monthly_posts"]
        plan.max_groups = spec["max_groups"]
        existing = [
            f for f in (plan.features or [])
            if isinstance(f, dict)
            and "Community Posting" not in str(f.get("label", ""))
            and "Shared Groups (Beta open" not in str(f.get("label", ""))
        ]
        # Replace old Splitwise row label for clarity
        existing = [
            f for f in existing
            if "Splitwise / Shared Groups" not in str(f.get("label", ""))
        ]
        plan.features = existing + spec["extra_features"]
        plan.save(update_fields=["max_monthly_posts", "max_groups", "features"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0003_subscriptionplan_max_groups_and_more"),
    ]

    operations = [
        migrations.RunPython(update_limits, noop_reverse),
    ]
