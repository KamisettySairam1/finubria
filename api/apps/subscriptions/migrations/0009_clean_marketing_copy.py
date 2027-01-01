"""Replace internal 'Future:' pricing context with clean user-facing Beta offer copy."""

from django.db import migrations


def polish_plan_copy(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")
    for plan in SubscriptionPlan.objects.all():
        if plan.slug == "free":
            plan.future_price_label = "Free forever"
            plan.save(update_fields=["future_price_label"])
        elif plan.slug == "plus":
            plan.future_price_label = "Early Beta offer — free before ₹99/mo standard pricing"
            plan.save(update_fields=["future_price_label"])
        elif plan.slug == "pro":
            plan.future_price_label = "Early Beta offer — lock in ₹99/mo before ₹299/mo pricing"
            plan.save(update_fields=["future_price_label"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0008_remove_soon_labels"),
    ]

    operations = [
        migrations.RunPython(polish_plan_copy, noop_reverse),
    ]
