import uuid

from django.conf import settings
from django.db import models


class SubscriptionPlan(models.Model):
    """DB-driven subscription tier (Free, Plus, Pro) with limits & feature matrix."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=32, unique=True)  # free | plus | pro
    name = models.CharField(max_length=64)
    tagline = models.CharField(max_length=180, blank=True, default="")
    badge = models.CharField(max_length=40, blank=True, default="")  # e.g. Most Popular, Coming Soon
    price_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    future_price_label = models.CharField(max_length=64, blank=True, default="")
    billing_period = models.CharField(max_length=24, default="month")
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)
    is_purchasable = models.BooleanField(default=False)  # True when gateway is enabled
    # Concrete numeric entitlements enforced cleanly when moving to paid tiers
    max_devices = models.PositiveIntegerField(default=2)
    ai_queries_per_hour = models.PositiveIntegerField(default=0)  # 0 = locked, 9999 = unlimited
    max_monthly_transactions = models.PositiveIntegerField(default=0)  # 0 = unlimited
    max_monthly_posts = models.PositiveIntegerField(default=5)  # 0 = unlimited
    max_groups = models.PositiveIntegerField(default=2)  # 0 = unlimited (future scope)
    max_notes = models.PositiveIntegerField(default=10)  # 0 = unlimited
    max_monthly_email_reminders = models.PositiveIntegerField(default=5)
    allowed_languages = models.JSONField(default=list, blank=True)  # ["en", "hi", "te"]
    # List of {"label": "...", "value": "Unlimited", "included": true, "status": "live"|"soon"}
    features = models.JSONField(default=list, blank=True)
    sort_order = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "subscription_plan"
        ordering = ["sort_order", "price_inr"]

    def __str__(self) -> str:
        return f"{self.name} (₹{self.price_inr}/{self.billing_period})"


class UserSubscription(models.Model):
    """Links each user to their current active plan (defaults to Plus during Beta)."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        TRIAL = "trial", "Beta / Trial"
        CANCELLED = "cancelled", "Cancelled"
        EXPIRED = "expired", "Expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="subscription",
    )
    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.PROTECT,
        related_name="subscribers",
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    provider = models.CharField(max_length=32, default="none")  # none | razorpay | cashfree
    provider_subscription_id = models.CharField(max_length=120, blank=True, default="")
    started_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "user_subscription"

    def __str__(self) -> str:
        return f"{self.user.username} → {self.plan.name} ({self.status})"


class PaymentOrder(models.Model):
    """Gateway-ready order log for Razorpay / Cashfree checkout & webhook confirmation."""

    class OrderStatus(models.TextChoices):
        CREATED = "created", "Created"
        PAID = "paid", "Paid"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="payment_orders",
    )
    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.PROTECT,
        related_name="orders",
    )
    amount_inr = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="INR")
    status = models.CharField(
        max_length=20,
        choices=OrderStatus.choices,
        default=OrderStatus.CREATED,
    )
    provider = models.CharField(max_length=32, default="placeholder")
    provider_order_id = models.CharField(max_length=120, blank=True, default="")
    provider_payment_id = models.CharField(max_length=120, blank=True, default="")
    webhook_payload = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "payment_order"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"Order {self.id} — {self.user.username} ({self.plan.slug} · ₹{self.amount_inr})"
