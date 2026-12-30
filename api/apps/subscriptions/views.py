import hashlib
import hmac

from django.conf import settings
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import PaymentOrder, SubscriptionPlan, UserSubscription
from .services import (
    get_or_create_user_subscription,
    is_payment_gateway_configured,
    serialize_plan,
)


class SubscriptionPlansView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        plans = SubscriptionPlan.objects.filter(is_active=True).order_by("sort_order", "price_inr")
        current_slug = None
        if request.user and request.user.is_authenticated:
            sub = get_or_create_user_subscription(request.user)
            current_slug = sub.plan.slug if sub else None
        return Response(
            {
                "gateway_enabled": is_payment_gateway_configured(),
                "gateway_provider": getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "") or "coming_soon",
                "current_plan_slug": current_slug,
                "results": [serialize_plan(p) for p in plans],
            }
        )


class MySubscriptionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        sub = get_or_create_user_subscription(request.user)
        if not sub:
            return Response({"detail": "No active plans configured."}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            {
                "plan": serialize_plan(sub.plan),
                "status": sub.status,
                "provider": sub.provider,
                "started_at": sub.started_at.isoformat(),
                "expires_at": sub.expires_at.isoformat() if sub.expires_at else None,
                "gateway_enabled": is_payment_gateway_configured(),
            }
        )


class SwitchPlanView(APIView):
    """Switches between free-tier beta plans (Free ↔ Plus). Paid Pro requires gateway."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        slug = (request.data.get("plan_slug") or "").strip().lower()
        target = SubscriptionPlan.objects.filter(slug=slug, is_active=True).first()
        if not target:
            return Response({"detail": "Plan not found."}, status=status.HTTP_404_NOT_FOUND)

        if target.price_inr > 0:
            return Response(
                {
                    "code": "payment_gateway_coming_soon",
                    "detail": (
                        f"{target.name} (₹{int(target.price_inr)}/{target.billing_period}) requires "
                        "online payment. Our payment gateway (UPI / Razorpay) is coming soon — "
                        "enjoy Plus for free during Beta!"
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        sub, _ = UserSubscription.objects.update_or_create(
            user=request.user,
            defaults={
                "plan": target,
                "status": UserSubscription.Status.ACTIVE,
                "provider": "none",
                "expires_at": None,
            },
        )
        return Response(
            {
                "detail": f"Switched to the {target.name} plan.",
                "plan": serialize_plan(sub.plan),
                "status": sub.status,
            }
        )


class CreateCheckoutView(APIView):
    """Gateway-ready checkout endpoint. Returns clean Coming Soon notice until keys are configured."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        slug = (request.data.get("plan_slug") or "pro").strip().lower()
        plan = SubscriptionPlan.objects.filter(slug=slug, is_active=True).first()
        if not plan:
            return Response({"detail": "Plan not found."}, status=status.HTTP_404_NOT_FOUND)

        if not is_payment_gateway_configured():
            return Response(
                {
                    "code": "payment_gateway_coming_soon",
                    "gateway_enabled": False,
                    "plan_slug": plan.slug,
                    "amount_inr": float(plan.price_inr),
                    "detail": (
                        "Online payments are coming soon! We haven't activated the payment gateway "
                        f"yet for {plan.name} (₹{int(plan.price_inr)}/{plan.billing_period}). "
                        "You currently have full Plus access for free during Beta."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Ready for live Razorpay / Cashfree order creation once env keys are supplied
        order = PaymentOrder.objects.create(
            user=request.user,
            plan=plan,
            amount_inr=plan.price_inr,
            currency="INR",
            status=PaymentOrder.OrderStatus.CREATED,
            provider=getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "razorpay"),
        )
        return Response(
            {
                "gateway_enabled": True,
                "order_id": str(order.id),
                "provider": order.provider,
                "amount_inr": float(order.amount_inr),
                "currency": order.currency,
                "plan_slug": plan.slug,
            },
            status=status.HTTP_201_CREATED,
        )


class PaymentWebhookView(APIView):
    """Placeholder HMAC-verified webhook receiver for future Razorpay / Cashfree callbacks."""

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        secret = getattr(settings, "PAYMENT_GATEWAY_WEBHOOK_SECRET", "").strip()
        if not secret:
            return Response(
                {"detail": "Payment webhook is not active yet."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        signature = (
            request.headers.get("X-Razorpay-Signature")
            or request.headers.get("X-Webhook-Signature")
            or ""
        )
        expected = hmac.new(
            secret.encode("utf-8"),
            request.body,
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return Response({"detail": "Invalid signature."}, status=status.HTTP_400_BAD_REQUEST)

        return Response({"received": True, "at": timezone.now().isoformat()})
