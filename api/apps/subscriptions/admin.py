from django.contrib import admin

from .models import PaymentOrder, SubscriptionPlan, UserSubscription


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "price_inr", "max_devices", "is_default", "is_active", "sort_order")
    list_filter = ("is_active", "is_default")


@admin.register(UserSubscription)
class UserSubscriptionAdmin(admin.ModelAdmin):
    list_display = ("user", "plan", "status", "provider", "started_at", "expires_at")
    list_filter = ("status", "plan")


@admin.register(PaymentOrder)
class PaymentOrderAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "plan", "amount_inr", "status", "provider", "created_at")
    list_filter = ("status", "provider")
