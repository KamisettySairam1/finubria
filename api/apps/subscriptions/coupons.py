"""Production validation & discount calculation engine for Gift Cards / Vouchers / Coupons."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Q
from django.utils import timezone

from .models import Coupon, CouponRedemption, PaymentOrder, SubscriptionPlan

RESERVATION_TTL_MINUTES = 30


class CouponValidationError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class CouponQuote:
    coupon: Coupon
    original_amount: Decimal
    discount_amount: Decimal
    final_amount: Decimal

    @property
    def is_free_after_discount(self) -> bool:
        return self.final_amount <= Decimal("0.00")

    def to_payload(self) -> dict:
        val_label = (
            f"{self.coupon.discount_value.normalize()}% off"
            if self.coupon.discount_type == Coupon.DiscountType.PERCENT
            else f"₹{_fmt_inr(self.coupon.discount_value)} off"
        )
        return {
            "valid": True,
            "code": self.coupon.code,
            "title": self.coupon.title or f"{self.coupon.code} ({val_label})",
            "description": self.coupon.description,
            "coupon_type": self.coupon.coupon_type,
            "discount_type": self.coupon.discount_type,
            "discount_value": float(self.coupon.discount_value),
            "original_amount_inr": float(self.original_amount),
            "discount_amount_inr": float(self.discount_amount),
            "final_amount_inr": float(self.final_amount),
            "is_free_after_discount": self.is_free_after_discount,
            "valid_until": self.coupon.valid_until.isoformat() if self.coupon.valid_until else None,
            "message": (
                f"Gift card {self.coupon.code} applied! You get this plan for ₹0."
                if self.is_free_after_discount
                else f"Coupon {self.coupon.code} applied — you save ₹{_fmt_inr(self.discount_amount)}!"
            ),
        }


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _fmt_inr(val: Decimal) -> str:
    q = _q2(val)
    return f"{int(q)}" if q == int(q) else f"{q:.2f}"


def _format_dt_for_user(dt, user) -> str:
    tz_name = (getattr(user, "preferred_timezone", "") or "Asia/Kolkata").strip()
    try:
        tz = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError):
        tz = ZoneInfo("Asia/Kolkata")
    return dt.astimezone(tz).strftime("%d %b %Y, %I:%M %p")


def _active_redemption_q():
    cutoff = timezone.now() - timedelta(minutes=RESERVATION_TTL_MINUTES)
    return Q(status=CouponRedemption.Status.REDEEMED) | Q(
        status=CouponRedemption.Status.RESERVED,
        redeemed_at__gte=cutoff,
    )


def calculate_discount(coupon: Coupon, original_amount: Decimal) -> Decimal:
    original_amount = _q2(max(Decimal("0.00"), Decimal(str(original_amount))))
    if original_amount <= Decimal("0.00"):
        return Decimal("0.00")

    if coupon.discount_type == Coupon.DiscountType.PERCENT:
        raw_discount = (original_amount * Decimal(str(coupon.discount_value))) / Decimal("100")
        discount = _q2(raw_discount)
        if coupon.max_discount_inr is not None and coupon.max_discount_inr > Decimal("0.00"):
            discount = min(discount, _q2(Decimal(str(coupon.max_discount_inr))))
    else:
        discount = _q2(Decimal(str(coupon.discount_value)))

    return _q2(max(Decimal("0.00"), min(original_amount, discount)))


def validate_coupon_for_user(
    raw_code: str,
    user,
    plan: SubscriptionPlan,
    *,
    for_update: bool = False,
) -> CouponQuote:
    code = (raw_code or "").strip().upper()
    if not code:
        raise CouponValidationError("coupon_empty", "Enter a coupon or gift card code.")

    qs = Coupon.objects.select_for_update() if for_update else Coupon.objects
    coupon = qs.filter(code=code).first()
    if not coupon:
        raise CouponValidationError("coupon_not_found", "This coupon code is not applicable.")

    if not coupon.is_active:
        raise CouponValidationError("coupon_inactive", "This coupon is no longer active.")

    if coupon.assigned_user_id and coupon.assigned_user_id != user.id:
        raise CouponValidationError(
            "coupon_wrong_user",
            "This gift card is assigned to a different account.",
        )

    now = timezone.now()
    if coupon.valid_from and now < coupon.valid_from:
        raise CouponValidationError(
            "coupon_not_started",
            f"This coupon is not active yet. Valid from {_format_dt_for_user(coupon.valid_from, user)}.",
        )
    if coupon.valid_until and now > coupon.valid_until:
        raise CouponValidationError("coupon_expired", "This coupon has expired.")

    allowed_slugs = [str(s).strip().lower() for s in (coupon.applicable_plan_slugs or []) if s]
    if allowed_slugs and plan.slug.lower() not in allowed_slugs:
        raise CouponValidationError(
            "coupon_wrong_plan",
            f"This coupon is not applicable for the {plan.name} plan.",
        )

    original_amount = _q2(Decimal(str(plan.price_inr)))
    if original_amount <= Decimal("0.00"):
        raise CouponValidationError(
            "coupon_not_needed",
            f"The {plan.name} plan is already free — no coupon needed.",
        )

    min_amount = _q2(Decimal(str(coupon.min_amount_inr or "0.00")))
    if original_amount < min_amount:
        raise CouponValidationError(
            "coupon_min_amount",
            f"This coupon requires a minimum payment of ₹{_fmt_inr(min_amount)}.",
        )

    # New-user eligibility check
    if coupon.new_users_only:
        has_paid_before = PaymentOrder.objects.filter(
            user=user,
            status=PaymentOrder.OrderStatus.PAID,
        ).exists()
        if has_paid_before:
            raise CouponValidationError(
                "coupon_new_users_only",
                "This coupon is only valid for new users.",
            )
        if coupon.new_user_window_days is not None:
            joined_cutoff = now - timedelta(days=int(coupon.new_user_window_days))
            if user.date_joined < joined_cutoff:
                raise CouponValidationError(
                    "coupon_new_users_only",
                    "This coupon is only valid for new users.",
                )

    # Global per-user limit: user can redeem ANY coupon only once
    if coupon.once_per_user_any_coupon:
        used_any = CouponRedemption.objects.filter(
            user=user,
        ).filter(_active_redemption_q()).exists()
        if used_any:
            raise CouponValidationError(
                "coupon_user_any_limit",
                "This coupon can be applied only once — you have already redeemed a coupon before.",
            )

    # Per-user limit for this specific coupon
    user_uses = (
        CouponRedemption.objects.filter(coupon=coupon, user=user)
        .filter(_active_redemption_q())
        .count()
    )
    per_user_limit = 1 if coupon.coupon_type == Coupon.CouponType.SINGLE_USER else max(1, int(coupon.max_uses_per_user or 1))
    if user_uses >= per_user_limit:
        raise CouponValidationError(
            "coupon_already_used_by_user",
            "This coupon can be applied only once per user."
            if per_user_limit == 1
            else f"You have already used this coupon the maximum {per_user_limit} times.",
        )

    # Total usage limit (single_user = 1 total, campaign = max_total_uses if configured)
    total_limit = 1 if coupon.coupon_type == Coupon.CouponType.SINGLE_USER else coupon.max_total_uses
    if total_limit is not None:
        active_total = (
            CouponRedemption.objects.filter(coupon=coupon)
            .filter(_active_redemption_q())
            .count()
        )
        if active_total >= total_limit or coupon.times_used >= total_limit:
            raise CouponValidationError(
                "coupon_exhausted",
                "This voucher has already been redeemed."
                if coupon.coupon_type == Coupon.CouponType.SINGLE_USER
                else "This coupon has reached its maximum usage limit.",
            )

    discount_amount = calculate_discount(coupon, original_amount)
    final_amount = _q2(max(Decimal("0.00"), original_amount - discount_amount))
    return CouponQuote(
        coupon=coupon,
        original_amount=original_amount,
        discount_amount=discount_amount,
        final_amount=final_amount,
    )
