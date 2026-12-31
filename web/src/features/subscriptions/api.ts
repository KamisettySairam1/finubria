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

export function startCheckout(planSlug: string, csrfToken: string) {
  return apiRequest<{
    gateway_enabled: boolean;
    order_id?: string;
    detail?: string;
  }>("/subscriptions/checkout/", {
    method: "POST",
    body: { plan_slug: planSlug },
    csrfToken,
  });
}
