import { apiRequest } from "../../shared/api";

export type PlanFeatureItem = {
  label: string;
  value: string;
  included: boolean;
  status: "live" | "soon" | string;
};

export type SubscriptionPlanItem = {
  id: string;
  slug: "free" | "plus" | "pro" | string;
  name: string;
  tagline: string;
  badge: string;
  price_inr: number;
  future_price_label: string;
  billing_period: string;
  is_default: boolean;
  is_purchasable: boolean;
  max_devices: number;
  ai_queries_per_hour: number;
  max_monthly_transactions: number;
  max_monthly_posts: number;
  max_groups: number;
  max_notes: number;
  max_monthly_email_reminders: number;
  allowed_languages: string[];
  features: PlanFeatureItem[];
};

export type PlansListResponse = {
  gateway_enabled: boolean;
  gateway_provider: string;
  current_plan_slug: string | null;
  results: SubscriptionPlanItem[];
};

export type MySubscriptionResponse = {
  plan: SubscriptionPlanItem;
  status: string;
  provider: string;
  started_at: string;
  expires_at: string | null;
  gateway_enabled: boolean;
};

export function fetchPlans(signal?: AbortSignal) {
  return apiRequest<PlansListResponse>("/subscriptions/plans/", { signal });
}

export function fetchMySubscription(signal?: AbortSignal) {
  return apiRequest<MySubscriptionResponse>("/subscriptions/me/", { signal });
}

export function switchPlan(planSlug: string, csrfToken: string) {
  return apiRequest<{ detail: string; plan: SubscriptionPlanItem; status: string }>(
    "/subscriptions/switch/",
    { method: "POST", body: { plan_slug: planSlug }, csrfToken },
  );
}

export type CouponQuote = {
  valid: boolean;
  code: string;
  title: string;
  description?: string;
  coupon_type: "single_user" | "campaign" | string;
  discount_type: "percent" | "flat" | string;
  discount_value: number;
  original_amount_inr: number;
  discount_amount_inr: number;
  final_amount_inr: number;
  is_free_after_discount: boolean;
  valid_until: string | null;
  message: string;
};

export function validateCoupon(code: string, planSlug: string, csrfToken: string) {
  return apiRequest<CouponQuote>("/subscriptions/coupons/validate/", {
    method: "POST",
    body: { code: code.trim().toUpperCase(), plan_slug: planSlug },
    csrfToken,
  });
}

export function startCheckout(planSlug: string, csrfToken: string, couponCode?: string) {
  return apiRequest<{
    gateway_enabled: boolean;
    redeemed_free?: boolean;
    order_id?: string;
    coupon_code?: string;
    original_amount_inr?: number;
    discount_amount_inr?: number;
    amount_inr?: number;
    plan?: SubscriptionPlanItem;
    detail?: string;
  }>("/subscriptions/checkout/", {
    method: "POST",
    body: {
      plan_slug: planSlug,
      ...(couponCode ? { coupon_code: couponCode.trim().toUpperCase() } : {}),
    },
    csrfToken,
  });
}
