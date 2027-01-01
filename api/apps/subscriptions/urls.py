from django.urls import path

from .views import (
    CreateCheckoutView,
    MyCouponHistoryView,
    MySubscriptionView,
    PaymentWebhookView,
    SubscriptionPlansView,
    SwitchPlanView,
    ValidateCouponView,
)

app_name = "subscriptions"

urlpatterns = [
    path("plans/", SubscriptionPlansView.as_view(), name="plans"),
    path("me/", MySubscriptionView.as_view(), name="me"),
    path("switch/", SwitchPlanView.as_view(), name="switch"),
    path("coupons/validate/", ValidateCouponView.as_view(), name="coupon-validate"),
    path("coupons/history/", MyCouponHistoryView.as_view(), name="coupon-history"),
    path("checkout/", CreateCheckoutView.as_view(), name="checkout"),
    path("webhook/", PaymentWebhookView.as_view(), name="webhook"),
]
