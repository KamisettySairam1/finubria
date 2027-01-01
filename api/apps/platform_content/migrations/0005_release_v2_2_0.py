"""Insert release notes for Finubria v2.2.0 major pre-release update."""

from datetime import date

from django.db import migrations


def seed_release_v2_2_0(apps, schema_editor):
    ReleaseNote = apps.get_model("platform_content", "ReleaseNote")
    if ReleaseNote.objects.filter(version="v2.2.0").exists():
        return

    # Demote previous latest note(s) and shift sort_order so v2.2.0 sits on top
    ReleaseNote.objects.filter(is_latest=True).update(is_latest=False)
    for note in ReleaseNote.objects.all():
        note.sort_order = (note.sort_order or 0) + 1
        note.save(update_fields=["sort_order"])

    ReleaseNote.objects.create(
        version="v2.2.0",
        title="Split, Mutual Agreements, Group Chats & Pre-Release Polish",
        summary=(
            "Major release introducing Splitwise-style bill splitting, dual-approval Mutual Agreements, "
            "WhatsApp-style Group & Direct chats with file attachments, Instagram-style Feed media, "
            "in-app Feedback, Recovery Agent ratings, and direct PDF downloads."
        ),
        released_at=date(2027, 1, 1),
        is_latest=True,
        sort_order=1,
        changes=[
            {"type": "new", "text": "Split (/split): Splitwise-style group expenses (equal or exact split), automatic debt simplification, and one-tap Settle Up."},
            {"type": "new", "text": "Mutual Agreements (/agreements): record physical or virtual transactions with another member and lock them as mutually agreed once both approve."},
            {"type": "new", "text": "In-app Feedback popup saving directly to our database and emailing finubriaofficial@gmail.com."},
            {"type": "new", "text": "Month & Year calendar picker (2026–2028) on Overview with timezone-accurate current month defaults and zero year-bleed calculations."},
            {"type": "new", "text": "Universal image & PDF preview modal across Feed, Groups, and Direct Messages."},
            {"type": "improved", "text": "Groups upgraded to WhatsApp-style group chat with file/image attachments and username invites (unlimited members)."},
            {"type": "improved", "text": "Direct Messages upgraded to WhatsApp-style chat list with Verify Username lookup before chatting."},
            {"type": "improved", "text": "Community Feed supports Instagram-style photo & PDF posts."},
            {"type": "improved", "text": "Recovery Agent Hub adds ratings, reviews, and direct agent contact."},
            {"type": "improved", "text": "AI Assistant renders Markdown, adds Full-Screen mode, shows up to 2 follow-ups after reply, labels Gemini as Model, and fixes Monitor profile alerts."},
            {"type": "improved", "text": "Direct binary PDF report downloads (no print dialog or new tab), unified Finubria app icon/favicon, and 80% + PAN posting requirement."},
            {"type": "fixed", "text": "Profile/KYC unsaved-changes guard now clears properly after async saves, and modals keep consistent height during loading."},
        ],
    )


def reverse_release_v2_2_0(apps, schema_editor):
    ReleaseNote = apps.get_model("platform_content", "ReleaseNote")
    ReleaseNote.objects.filter(version="v2.2.0").delete()
    latest = ReleaseNote.objects.order_by("sort_order", "-released_at").first()
    if latest:
        latest.is_latest = True
        latest.save(update_fields=["is_latest"])


class Migration(migrations.Migration):
    dependencies = [
        ("platform_content", "0004_rebrand_to_finubria"),
    ]

    operations = [
        migrations.RunPython(seed_release_v2_2_0, reverse_release_v2_2_0),
    ]
