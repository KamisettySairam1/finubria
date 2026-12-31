"""Seed Free, Plus (default Beta plan), and Pro (₹99/mo placeholder) plans."""

from decimal import Decimal

from django.db import migrations


PLANS = [
    {
        "slug": "free",
        "name": "Free",
        "tagline": "Essential everyday money tracking — always free, forever.",
        "badge": "Always Free",
        "price_inr": Decimal("0.00"),
        "future_price_label": "₹0 / month forever",
        "billing_period": "month",
        "is_default": False,
        "is_purchasable": False,
        "max_devices": 1,
        "ai_queries_per_hour": 0,
        "max_monthly_transactions": 50,
        "max_monthly_email_reminders": 5,
        "allowed_languages": ["en"],
        "sort_order": 1,
        "features": [
            {"label": "Overview & Monthly/Yearly Cash Flow", "value": "Included", "included": True, "status": "live"},
            {"label": "Transactions & Basic Loans", "value": "Up to 50 / month", "included": True, "status": "live"},
            {"label": "Recurring Monthly EMI Tracker", "value": "Up to 3 active", "included": True, "status": "live"},
            {"label": "Active Signed-In Devices", "value": "1 device", "included": True, "status": "live"},
            {"label": "App Language", "value": "English only", "included": True, "status": "live"},
            {"label": "Floating Calculator & Lifestyle Check", "value": "Included", "included": True, "status": "live"},
            {"label": "Email Reminders (Brevo)", "value": "Up to 5 / month", "included": True, "status": "live"},
            {"label": "Release Notes, FAQs, About & Terms", "value": "Included", "included": True, "status": "live"},
            {"label": "Splitwise / Shared Groups", "value": "Plus & Pro", "included": False, "status": "live"},
            {"label": "DhanSetu AI Financial Assistant", "value": "Plus & Pro", "included": False, "status": "live"},
            {"label": "Bulk Import (PDF / Excel / CSV)", "value": "Plus & Pro", "included": False, "status": "live"},
            {"label": "Multi-Language (Hindi & Telugu)", "value": "Plus & Pro", "included": False, "status": "live"},
            {"label": "Auto WhatsApp & Branded SMS Alerts", "value": "Pro (Soon)", "included": False, "status": "soon"},
        ],
    },
    {
        "slug": "plus",
        "name": "Plus",
        "tagline": "Complete personal & shared finance toolkit — FREE during Beta!",
        "badge": "Most Popular",
        "price_inr": Decimal("0.00"),
        "future_price_label": "Future: ₹99–₹199 / month",
        "billing_period": "month",
        "is_default": True,
        "is_purchasable": False,
        "max_devices": 2,
        "ai_queries_per_hour": 15,
        "max_monthly_transactions": 0,  # Unlimited
        "max_monthly_email_reminders": 50,
        "allowed_languages": ["en", "hi", "te"],
        "sort_order": 2,
        "features": [
            {"label": "Everything in Free", "value": "Included", "included": True, "status": "live"},
            {"label": "Transactions, Loans & Recurring EMIs", "value": "Unlimited", "included": True, "status": "live"},
            {"label": "Active Signed-In Devices", "value": "Up to 2 devices", "included": True, "status": "live"},
            {"label": "Multi-Language Hybrid i18n", "value": "English, Hindi & Telugu", "included": True, "status": "live"},
            {"label": "Splitwise / Shared Groups & Approvals", "value": "Unlimited", "included": True, "status": "live"},
            {"label": "DhanSetu AI Financial Assistant", "value": "Up to 15 queries / hr", "included": True, "status": "live"},
            {"label": "Bulk Import (SBI/HDFC PDF, Excel, CSV)", "value": "Included", "included": True, "status": "live"},
            {"label": "Encrypted Receipt Photos & Full Exports", "value": "CSV + PDF", "included": True, "status": "live"},
            {"label": "Email Reminders & Auto Overdue Alerts", "value": "Up to 50 / month", "included": True, "status": "live"},
            {"label": "Global Search (Ctrl+K) & Quick Add", "value": "Included", "included": True, "status": "live"},
            {"label": "Auto WhatsApp Cloud Reminders", "value": "Pro (Soon)", "included": False, "status": "soon"},
            {"label": "Branded SMS OTP & Due Alerts (DLT)", "value": "Pro (Soon)", "included": False, "status": "soon"},
            {"label": "DigiLocker Auto-KYC Verification", "value": "Pro (Soon)", "included": False, "status": "soon"},
        ],
    },
    {
        "slug": "pro",
        "name": "Pro",
        "tagline": "Power automation, unlimited AI & multi-channel alerts — launching soon.",
        "badge": "Coming Soon",
        "price_inr": Decimal("99.00"),
        "future_price_label": "Future: ₹299–₹599 / month",
        "billing_period": "month",
        "is_default": False,
        "is_purchasable": False,
        "max_devices": 4,
        "ai_queries_per_hour": 9999,  # Unlimited
        "max_monthly_transactions": 0,  # Unlimited
        "max_monthly_email_reminders": 0,  # Unlimited
        "allowed_languages": ["en", "hi", "te"],
        "sort_order": 3,
        "features": [
            {"label": "Everything in Plus", "value": "Included", "included": True, "status": "live"},
            {"label": "Active Signed-In Devices", "value": "Up to 4 devices", "included": True, "status": "live"},
            {"label": "DhanSetu AI Financial Assistant", "value": "Unlimited priority", "included": True, "status": "soon"},
            {"label": "Automatic WhatsApp Cloud Reminders", "value": "Coming Soon", "included": True, "status": "soon"},
            {"label": "Branded SMS OTP & Due Alerts (DLT)", "value": "Coming Soon", "included": True, "status": "soon"},
            {"label": "DigiLocker Auto-KYC Verification", "value": "Coming Soon", "included": True, "status": "soon"},
            {"label": "Automated Email Reminders", "value": "Unlimited", "included": True, "status": "soon"},
            {"label": "Bank SMS / Auto-Sync Integrations", "value": "Roadmap", "included": True, "status": "soon"},
            {"label": "Priority Support & Early Feature Access", "value": "Included", "included": True, "status": "soon"},
        ],
    },
]


def seed_plans(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")
    UserSubscription = apps.get_model("subscriptions", "UserSubscription")
    User = apps.get_model("accounts", "User")

    plus_plan = None
    for data in PLANS:
        obj, _ = SubscriptionPlan.objects.update_or_create(
            slug=data["slug"],
            defaults={**data, "is_active": True},
        )
        if data["slug"] == "plus":
            plus_plan = obj

    if plus_plan:
        for user in User.objects.all():
            UserSubscription.objects.get_or_create(
                user=user,
                defaults={
                    "plan": plus_plan,
                    "status": "trial",
                    "provider": "none",
                },
            )


def unseed_plans(apps, schema_editor):
    SubscriptionPlan = apps.get_model("subscriptions", "SubscriptionPlan")
    UserSubscription = apps.get_model("subscriptions", "UserSubscription")
    UserSubscription.objects.all().delete()
    SubscriptionPlan.objects.filter(slug__in=["free", "plus", "pro"]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0001_initial"),
        ("accounts", "0012_user_accepted_terms_at_user_accepted_terms_version_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_plans, unseed_plans),
    ]
