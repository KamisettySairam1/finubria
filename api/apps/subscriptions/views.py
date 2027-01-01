from datetime import timedelta
from decimal import Decimal
import hashlib
import hmac

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .coupons import CouponValidationError, validate_coupon_for_user
from .models import Coupon, CouponRedemption, PaymentOrder, SubscriptionPlan, UserSubscription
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


class ValidateCouponView(APIView):
    """Validates a gift card, voucher, or coupon code against the selected subscription plan."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        raw_code = request.data.get("code") or request.data.get("coupon_code") or ""
        slug = (request.data.get("plan_slug") or "pro").strip().lower()
        plan = SubscriptionPlan.objects.filter(slug=slug, is_active=True).first()
        if not plan:
            return Response({"detail": "Plan not found."}, status=status.HTTP_404_NOT_FOUND)

        try:
            quote = validate_coupon_for_user(raw_code, request.user, plan, for_update=False)
        except CouponValidationError as exc:
            return Response(
                {"valid": False, "code": exc.code, "detail": exc.message},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(quote.to_payload())


class MyCouponHistoryView(APIView):
    """Returns the authenticated user's redeemed gift cards and coupons."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        rows = (
            CouponRedemption.objects.filter(user=request.user)
            .select_related("coupon", "plan")
            .order_by("-redeemed_at")[:50]
        )
        return Response(
            {
                "results": [
                    {
                        "id": str(r.id),
                        "code": r.coupon.code,
                        "title": r.coupon.title,
                        "plan_name": r.plan.name if r.plan else "",
                        "original_amount_inr": float(r.original_amount_inr),
                        "discount_amount_inr": float(r.discount_amount_inr),
                        "final_amount_inr": float(r.final_amount_inr),
                        "status": r.status,
                        "redeemed_at": r.redeemed_at.isoformat(),
                    }
                    for r in rows
                ]
            }
        )


class CreateCheckoutView(APIView):
    """Gateway-ready checkout endpoint with full coupon / gift card redemption support."""

    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        slug = (request.data.get("plan_slug") or "pro").strip().lower()
        raw_coupon = (request.data.get("coupon_code") or request.data.get("code") or "").strip()
        plan = SubscriptionPlan.objects.filter(slug=slug, is_active=True).first()
        if not plan:
            return Response({"detail": "Plan not found."}, status=status.HTTP_404_NOT_FOUND)

        quote = None
        if raw_coupon:
            try:
                quote = validate_coupon_for_user(raw_coupon, request.user, plan, for_update=True)
            except CouponValidationError as exc:
                return Response(
                    {"code": exc.code, "detail": exc.message},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        original_amount = plan.price_inr
        discount_amount = quote.discount_amount if quote else Decimal("0.00")
        final_amount = quote.final_amount if quote else original_amount

        # 100% Gift Card / Free Voucher — activate immediately without needing payment gateway!
        if quote and quote.is_free_after_discount:
            order = PaymentOrder.objects.create(
                user=request.user,
                plan=plan,
                coupon=quote.coupon,
                coupon_code=quote.coupon.code,
                original_amount_inr=original_amount,
                discount_amount_inr=discount_amount,
                amount_inr=Decimal("0.00"),
                currency="INR",
                status=PaymentOrder.OrderStatus.PAID,
                provider="voucher",
            )
            CouponRedemption.objects.create(
                coupon=quote.coupon,
                user=request.user,
                plan=plan,
                order=order,
                original_amount_inr=original_amount,
                discount_amount_inr=discount_amount,
                final_amount_inr=Decimal("0.00"),
                status=CouponRedemption.Status.REDEEMED,
            )
            Coupon.objects.filter(pk=quote.coupon.pk).update(times_used=F("times_used") + 1)

            days = 365 if plan.billing_period == "year" else 30
            expires_at = timezone.now() + timedelta(days=days)
            sub, _ = UserSubscription.objects.update_or_create(
                user=request.user,
                defaults={
                    "plan": plan,
                    "status": UserSubscription.Status.ACTIVE,
                    "provider": "voucher",
                    "expires_at": expires_at,
                },
            )
            return Response(
                {
                    "gateway_enabled": is_payment_gateway_configured(),
                    "redeemed_free": True,
                    "order_id": str(order.id),
                    "coupon_code": quote.coupon.code,
                    "original_amount_inr": float(original_amount),
                    "discount_amount_inr": float(discount_amount),
                    "amount_inr": 0.0,
                    "plan": serialize_plan(sub.plan),
                    "expires_at": expires_at.isoformat(),
                    "detail": (
                        f"Gift card {quote.coupon.code} redeemed! "
                        f"You are now on {plan.name} until {expires_at.strftime('%d %b %Y')}."
                    ),
                },
                status=status.HTTP_201_CREATED,
            )

        if not is_payment_gateway_configured():
            coupon_note = (
                f" Your coupon {quote.coupon.code} is valid and saves ₹{discount_amount:.2f} "
                f"(updated payable: ₹{final_amount:.2f})."
                if quote
                else ""
            )
            return Response(
                {
                    "code": "payment_gateway_coming_soon",
                    "gateway_enabled": False,
                    "plan_slug": plan.slug,
                    "original_amount_inr": float(original_amount),
                    "discount_amount_inr": float(discount_amount),
                    "amount_inr": float(final_amount),
                    "coupon_code": quote.coupon.code if quote else "",
                    "detail": (
                        "Online payments are coming soon! We haven't activated the payment gateway "
                        f"yet for {plan.name} (₹{int(plan.price_inr)}/{plan.billing_period})."
                        f"{coupon_note} You currently have full Plus access for free during Beta."
                    ),
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        # Ready for live Razorpay / Cashfree order creation with discounted payable amount
        order = PaymentOrder.objects.create(
            user=request.user,
            plan=plan,
            coupon=quote.coupon if quote else None,
            coupon_code=quote.coupon.code if quote else "",
            original_amount_inr=original_amount,
            discount_amount_inr=discount_amount,
            amount_inr=final_amount,
            currency="INR",
            status=PaymentOrder.OrderStatus.CREATED,
            provider=getattr(settings, "PAYMENT_GATEWAY_PROVIDER", "razorpay"),
        )
        if quote:
            CouponRedemption.objects.create(
                coupon=quote.coupon,
                user=request.user,
                plan=plan,
                order=order,
                original_amount_inr=original_amount,
                discount_amount_inr=discount_amount,
                final_amount_inr=final_amount,
                status=CouponRedemption.Status.RESERVED,
            )
        return Response(
            {
                "gateway_enabled": True,
                "order_id": str(order.id),
                "provider": order.provider,
                "original_amount_inr": float(original_amount),
                "discount_amount_inr": float(discount_amount),
                "amount_inr": float(final_amount),
                "coupon_code": quote.coupon.code if quote else "",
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
