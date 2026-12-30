import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../../app/SessionContext";
import { useCustomAlert } from "../../components/ui/CustomAlertService";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import {
  fetchPlans,
  startCheckout,
  switchPlan,
  type SubscriptionPlanItem,
} from "./api";

type Props = {
  open: boolean;
  onClose: () => void;
};

export function SubscriptionsModal({ open, onClose }: Props) {
  const { csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([]);
  const [currentSlug, setCurrentSlug] = useState<string>("plus");
  const [gatewayEnabled, setGatewayEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useModalScrollLock(open, onClose);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchPlans(ctrl.signal)
      .then((res) => {
        setPlans(res.results || []);
        setCurrentSlug(res.current_plan_slug || "plus");
        setGatewayEnabled(Boolean(res.gateway_enabled));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load plans.");
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open]);

  async function handleSelectPlan(plan: SubscriptionPlanItem) {
    if (plan.slug === currentSlug) return;
    setBusySlug(plan.slug);
    try {
      if (plan.price_inr > 0) {
        await startCheckout(plan.slug, csrfToken);
        showAlert(`Checkout started for ${plan.name}.`, "success");
      } else {
        const res = await switchPlan(plan.slug, csrfToken);
        setCurrentSlug(res.plan.slug);
        showAlert(res.detail, "success");
        window.dispatchEvent(new CustomEvent("dhansetu:sync-tick"));
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Payment gateway is coming soon! You currently have full Plus access for free during Beta.";
      showAlert(msg, "warning");
    } finally {
      setBusySlug(null);
    }
  }

  if (!open) return null;

  return createPortal(
    <div
      className="ds-modal-backdrop ds-platform-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-modal-title"
      onClick={onClose}
    >
      <div className="ds-modal ds-platform-modal sub-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ds-platform-header">
          <div>
            <span className="ds-platform-eyebrow">💎 PLANS &amp; SUBSCRIPTION</span>
            <h2 id="sub-modal-title">Choose the plan that fits your money</h2>
            <p>
              Core tracking stays free forever. Enjoy <strong>Plus FREE during Beta</strong> — online
              payments for <strong>Pro</strong> launch soon!
            </p>
          </div>
          <button className="icon-close-button" type="button" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="ds-platform-body">
          <div className="sub-beta-notice">
            <span>🎉</span>
            <span>
              <strong>Beta Access Active:</strong> You are currently on the{" "}
              <strong>{plans.find((p) => p.slug === currentSlug)?.name || "Plus"}</strong> plan at ₹0/month.
              {!gatewayEnabled &&
                " Payment gateway (Razorpay / UPI AutoPay) is ready in code and activates soon."}
            </span>
          </div>

          {loading && <div className="ds-platform-state">Loading plans…</div>}
          {error && <div className="inline-alert" role="alert">{error}</div>}

          {!loading && !error && (
            <div className="sub-cards-grid">
              {plans.map((plan) => {
                const isCurrent = plan.slug === currentSlug;
                const isPopular = plan.slug === "plus";
                const isPro = plan.slug === "pro";
                return (
                  <article
                    key={plan.id}
                    className={`sub-card${isPopular ? " is-popular" : ""}${isPro ? " is-pro" : ""}${isCurrent ? " is-current" : ""}`}
                  >
                    <div className="sub-card-top">
                      <div className="sub-card-title-row">
                        <h3>{plan.name}</h3>
                        {isCurrent ? (
                          <span className="sub-badge is-current">Current Plan</span>
                        ) : plan.badge ? (
                          <span className={`sub-badge${isPopular ? " is-popular" : isPro ? " is-pro" : ""}`}>
                            {plan.badge}
                          </span>
                        ) : null}
                      </div>
                      <p className="sub-tagline">{plan.tagline}</p>

                      <div className="sub-price-row">
                        <span className="sub-price">
                          ₹{Math.round(plan.price_inr)}
                        </span>
                        <span className="sub-period">/ {plan.billing_period}</span>
                      </div>
                      {plan.future_price_label && (
                        <span className="sub-future-note">{plan.future_price_label}</span>
                      )}

                      <div className="sub-limit-pills">
                        <span>{plan.max_devices} device{plan.max_devices === 1 ? "" : "s"}</span>
                        <span>
                          {plan.max_monthly_posts === 0
                            ? "Unlimited posts"
                            : `${plan.max_monthly_posts} posts/mo`}
                        </span>
                        <span>
                          {plan.max_groups === 0
                            ? "Unlimited groups"
                            : `${plan.max_groups} groups (future)`}
                        </span>
                        <span>
                          {plan.ai_queries_per_hour === 0
                            ? "No AI"
                            : plan.ai_queries_per_hour >= 9999
                              ? "Unlimited AI"
                              : `${plan.ai_queries_per_hour} AI/hr`}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className={`sub-cta${isCurrent ? " is-current" : isPopular ? " is-primary" : isPro ? " is-pro" : ""}`}
                      disabled={isCurrent || busySlug !== null}
                      onClick={() => void handleSelectPlan(plan)}
                    >
                      {busySlug === plan.slug
                        ? "Please wait…"
                        : isCurrent
                          ? "✓ Current Plan"
                          : isPro && !gatewayEnabled
                            ? "Upgrade to Pro · Coming Soon"
                            : isPro
                              ? `Upgrade to Pro (₹${Math.round(plan.price_inr)}/mo)`
                              : `Switch to ${plan.name}`}
                    </button>

                    <ul className="sub-feature-list">
                      {plan.features.map((feat, idx) => (
                        <li key={idx} className={feat.included ? "is-yes" : "is-no"}>
                          <span className="sub-tick" aria-hidden="true">
                            {feat.included ? (feat.status === "soon" ? "◷" : "✓") : "—"}
                          </span>
                          <span className="sub-feat-label">{feat.label}</span>
                          <span className={`sub-feat-val${feat.status === "soon" ? " is-soon" : ""}`}>
                            {feat.value}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            No credit card required · Free &amp; Plus stay ₹0 during Beta · Cancel anytime once live.
          </span>
          <button type="button" className="secondary-button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
