"""Register the Notes tool inside AppFeature so it appears in Tools & Mobile More."""

from django.db import migrations


def seed_notes_feature(apps, schema_editor):
    AppFeature = apps.get_model("features", "AppFeature")
    AppFeature.objects.update_or_create(
        feature_key="notes",
        defaults={
            "module_key": "tools",
            "is_enabled": True,
            "is_public": False,
            "sort_order": 55,
            "config": {
                "display_name": "Notes",
                "module_label": "Tools",
                "module_icon": "◷",
                "route": "/notes",
                "icon": "📝",
                "eyebrow": "PERSONAL SCRATCHPAD",
                "title": "Notes",
                "description": "Private finance & daily notes",
                "subtitle": "Capture unlimited ideas, receipts, budgets & reminders — mobile Notes style.",
            },
        },
    )


def remove_notes_feature(apps, schema_editor):
    AppFeature = apps.get_model("features", "AppFeature")
    AppFeature.objects.filter(feature_key="notes").delete()


class Migration(migrations.Migration):
    dependencies = [
        ("notes", "0001_initial"),
        ("features", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_notes_feature, remove_notes_feature),
    ]
