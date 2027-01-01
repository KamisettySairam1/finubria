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


class Coupon(models.Model):
    """DB-driven Gift Cards, Vouchers & Promotional Coupons for subscription payments."""

    class CouponType(models.TextChoices):
        SINGLE_USER = "single_user", "Single-use voucher (1 user only)"
        CAMPAIGN = "campaign", "Campaign coupon (multiple users within window)"

    class DiscountType(models.TextChoices):
        PERCENT = "percent", "Percentage off (%)"
        FLAT = "flat", "Flat amount off (₹)"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=64, unique=True, db_index=True)
    title = models.CharField(max_length=120, blank=True, default="")
    description = models.CharField(max_length=240, blank=True, default="")
    coupon_type = models.CharField(
        max_length=20,
        choices=CouponType.choices,
        default=CouponType.SINGLE_USER,
    )
    discount_type = models.CharField(
        max_length=16,
        choices=DiscountType.choices,
        default=DiscountType.FLAT,
    )
    discount_value = models.DecimalField(max_digits=10, decimal_places=2)
    max_discount_inr = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    min_amount_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Empty list = applies to all paid plans; otherwise list of slugs e.g. ["pro"]
    applicable_plan_slugs = models.JSONField(default=list, blank=True)
    valid_from = models.DateTimeField(null=True, blank=True)
    valid_until = models.DateTimeField(null=True, blank=True)
    # For campaign coupons: null = unlimited total uses. For single_user: effectively 1.
    max_total_uses = models.PositiveIntegerField(null=True, blank=True)
    # Max redemptions of this specific coupon per user (default 1 = once per user)
    max_uses_per_user = models.PositiveIntegerField(default=1)
    times_used = models.PositiveIntegerField(default=0)
    # Extra eligibility rules
    once_per_user_any_coupon = models.BooleanField(
        default=False,
        help_text="If checked, blocks users who have previously redeemed any coupon.",
    )
    new_users_only = models.BooleanField(
        default=False,
        help_text="If checked, only users with no prior paid subscription order can use this.",
    )
    new_user_window_days = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Optional: restrict to accounts created within the last N days.",
    )
    # Optional: lock a personal gift card / voucher to one specific user
    assigned_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_coupons",
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "subscription_coupon"
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        self.code = (self.code or "").strip().upper()
        if self.coupon_type == self.CouponType.SINGLE_USER:
            self.max_total_uses = 1
            self.max_uses_per_user = 1
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        val = (
            f"{self.discount_value}% off"
            if self.discount_type == self.DiscountType.PERCENT
            else f"₹{self.discount_value} off"
        )
        return f"{self.code} ({val} · {self.get_coupon_type_display()})"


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
    coupon = models.ForeignKey(
        Coupon,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="orders",
    )
    coupon_code = models.CharField(max_length=64, blank=True, default="")
    original_amount_inr = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    discount_amount_inr = models.DecimalField(max_digits=10, decimal_places=2, default=0)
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


class CouponRedemption(models.Model):
    """Audit & enforcement log of every voucher/coupon usage per user and order."""

    class Status(models.TextChoices):
        RESERVED = "reserved", "Reserved (awaiting payment)"
        REDEEMED = "redeemed", "Redeemed"
        RELEASED = "released", "Released"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    coupon = models.ForeignKey(
        Coupon,
        on_delete=models.PROTECT,
        related_name="redemptions",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="coupon_redemptions",
    )
    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="coupon_redemptions",
    )
    order = models.ForeignKey(
        PaymentOrder,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="coupon_redemptions",
    )
    original_amount_inr = models.DecimalField(max_digits=10, decimal_places=2)
    discount_amount_inr = models.DecimalField(max_digits=10, decimal_places=2)
    final_amount_inr = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.REDEEMED,
    )
    redeemed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "subscription_coupon_redemption"
        ordering = ["-redeemed_at"]
        indexes = [
            models.Index(fields=["coupon", "user", "status"], name="coupon_red_cu_idx"),
            models.Index(fields=["user", "status"], name="coupon_red_user_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.coupon.code} → {self.user.username} ({self.status} · -₹{self.discount_amount_inr})"
