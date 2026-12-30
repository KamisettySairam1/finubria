from django.urls import path

from .views import (
    CreateCheckoutView,
    MySubscriptionView,
    PaymentWebhookView,
    SubscriptionPlansView,
    SwitchPlanView,
)

app_name = "subscriptions"

urlpatterns = [
    path("plans/", SubscriptionPlansView.as_view(), name="plans"),
    path("me/", MySubscriptionView.as_view(), name="me"),
    path("switch/", SwitchPlanView.as_view(), name="switch"),
    path("checkout/", CreateCheckoutView.as_view(), name="checkout"),
    path("webhook/", PaymentWebhookView.as_view(), name="webhook"),
]
