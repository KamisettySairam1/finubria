"""Helpers for resolving active plans, entitlements, and gateway readiness."""

from __future__ import annotations

from django.conf import settings

from .models import SubscriptionPlan, UserSubscription


def is_payment_gateway_configured() -> bool:
    provider = getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "").strip().lower()
    key_id = getattr(settings, "PAYMENT_GATEWAY_KEY_ID", "").strip()
    key_secret = getattr(settings, "PAYMENT_GATEWAY_KEY_SECRET", "").strip()
    return bool(provider in {"razorpay", "cashfree"} and key_id and key_secret)


def get_default_plan() -> SubscriptionPlan | None:
    return (
        SubscriptionPlan.objects.filter(is_active=True, is_default=True).first()
        or SubscriptionPlan.objects.filter(is_active=True, slug="plus").first()
        or SubscriptionPlan.objects.filter(is_active=True).order_by("sort_order").first()
    )


def get_or_create_user_subscription(user) -> UserSubscription | None:
    sub = UserSubscription.objects.filter(user=user).select_related("plan").first()
    if sub:
        return sub
    default_plan = get_default_plan()
    if not default_plan:
        return None
    sub, _ = UserSubscription.objects.get_or_create(
        user=user,
        defaults={
            "plan": default_plan,
            "status": UserSubscription.Status.TRIAL,
            "provider": "none",
        },
    )
    return sub


def serialize_plan(plan: SubscriptionPlan) -> dict:
    return {
        "id": str(plan.id),
        "slug": plan.slug,
        "name": plan.name,
        "tagline": plan.tagline,
        "badge": plan.badge,
        "price_inr": float(plan.price_inr),
        "future_price_label": plan.future_price_label,
        "billing_period": plan.billing_period,
        "is_default": plan.is_default,
        "is_purchasable": bool(plan.is_purchasable and is_payment_gateway_configured()),
        "max_devices": plan.max_devices,
        "ai_queries_per_hour": plan.ai_queries_per_hour,
        "max_monthly_transactions": plan.max_monthly_transactions,
        "max_monthly_posts": plan.max_monthly_posts,
        "max_groups": plan.max_groups,
        "max_notes": plan.max_notes,
        "max_monthly_email_reminders": plan.max_monthly_email_reminders,
        "allowed_languages": plan.allowed_languages or ["en"],
        "features": plan.features or [],
    }
