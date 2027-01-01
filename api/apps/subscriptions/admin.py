from django.contrib import admin

from .models import Coupon, CouponRedemption, PaymentOrder, SubscriptionPlan, UserSubscription


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "price_inr", "max_devices", "is_default", "is_active", "sort_order")
    list_filter = ("is_active", "is_default")


@admin.register(UserSubscription)
class UserSubscriptionAdmin(admin.ModelAdmin):
    list_display = ("user", "plan", "status", "provider", "started_at", "expires_at")
    list_filter = ("status", "plan")


@admin.register(Coupon)
class CouponAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "coupon_type",
        "discount_type",
        "discount_value",
        "times_used",
        "max_total_uses",
        "new_users_only",
        "once_per_user_any_coupon",
        "valid_from",
        "valid_until",
        "is_active",
    )
    list_filter = ("is_active", "coupon_type", "discount_type", "new_users_only", "once_per_user_any_coupon")
    search_fields = ("code", "title", "description")
    readonly_fields = ("times_used", "created_at", "updated_at")
    raw_id_fields = ("assigned_user",)


@admin.register(CouponRedemption)
class CouponRedemptionAdmin(admin.ModelAdmin):
    list_display = ("coupon", "user", "plan", "original_amount_inr", "discount_amount_inr", "final_amount_inr", "status", "redeemed_at")
    list_filter = ("status", "plan")
    search_fields = ("coupon__code", "user__username", "user__email")
    readonly_fields = ("redeemed_at",)


@admin.register(PaymentOrder)
class PaymentOrderAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "plan", "original_amount_inr", "coupon_code", "discount_amount_inr", "amount_inr", "status", "provider", "created_at")
    list_filter = ("status", "provider")
    search_fields = ("coupon_code", "user__username", "user__email")
