import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../../app/SessionContext";
import { useSubscription } from "../../app/SubscriptionContext";
import { useI18n } from "../../i18n/I18nContext";
import { useCustomAlert } from "../../components/ui/CustomAlertService";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import {
  startCheckout,
  switchPlan,
  validateCoupon,
  type CouponQuote,
  type SubscriptionPlanItem,
} from "./api";

function formatInrShort(val: number): string {
  return Number.isInteger(val) ? `₹${val}` : `₹${val.toFixed(2)}`;
}

type Props = {
  open: boolean;
  onClose: () => void;
};

export function SubscriptionsModal({ open, onClose }: Props) {
  const { csrfToken } = useSession();
  const {
    plans,
    currentSlug,
    gatewayEnabled,
    loading,
    error,
    refreshPlans,
    setCurrentSlugLocal,
  } = useSubscription();
  const { showAlert } = useCustomAlert();
  const { t } = useI18n();
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<CouponQuote | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  useModalScrollLock(open, onClose);

  // Plans are preloaded on login — silently refresh only if empty.
  useEffect(() => {
    if (open && plans.length === 0 && !loading) {
      void refreshPlans();
    }
  }, [open, plans.length, loading, refreshPlans]);

  const paidPlan = plans.find((p) => p.price_inr > 0) ?? plans.find((p) => p.slug === "pro");

  async function handleApplyCoupon(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = couponInput.trim().toUpperCase();
    if (!cleaned) {
      setCouponError("Enter a coupon or gift card code.");
      return;
    }
    const targetSlug = paidPlan?.slug || "pro";
    setCouponBusy(true);
    setCouponError(null);
    try {
      const quote = await validateCoupon(cleaned, targetSlug, csrfToken);
      setAppliedCoupon(quote);
      setCouponInput(quote.code);
      showAlert(quote.message, "success");
    } catch (err: unknown) {
      setAppliedCoupon(null);
      setCouponError(
        err instanceof Error ? err.message : "This coupon code is not applicable.",
      );
    } finally {
      setCouponBusy(false);
    }
  }

  function handleClearCoupon() {
    setAppliedCoupon(null);
    setCouponInput("");
    setCouponError(null);
  }

  async function handleSelectPlan(plan: SubscriptionPlanItem) {
    if (plan.slug === currentSlug) return;
    setBusySlug(plan.slug);
    try {
      if (plan.price_inr > 0) {
        const res = await startCheckout(plan.slug, csrfToken, appliedCoupon?.code);
        if (res.redeemed_free && res.plan) {
          setCurrentSlugLocal(res.plan.slug);
          setAppliedCoupon(null);
          setCouponInput("");
          setCouponError(null);
          showAlert(res.detail || `Gift card redeemed! ${plan.name} is now active.`, "success");
          window.dispatchEvent(new CustomEvent("app:sync-tick"));
        } else {
          showAlert(res.detail || `Checkout started for ${plan.name}.`, "success");
        }
      } else {
        const res = await switchPlan(plan.slug, csrfToken);
        setCurrentSlugLocal(res.plan.slug);
        showAlert(res.detail, "success");
        window.dispatchEvent(new CustomEvent("app:sync-tick"));
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Online payments for Pro are not enabled yet. You currently have Plus access for free during Beta.";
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
            <span className="ds-platform-eyebrow">💎 {t("sub.eyebrow", "PLANS & SUBSCRIPTION")}</span>
            <h2 id="sub-modal-title">{t("sub.title", "Choose the plan that fits your money")}</h2>
            <p>
              Core tracking stays free forever. Enjoy <strong>Plus FREE during Beta</strong> — upgrade
              to <strong>Pro</strong> for full briefings &amp; unlimited quotas.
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
                " Online billing for Pro is paused during Beta."}
            </span>
          </div>

          {paidPlan && (
            <form className="sub-coupon-box" onSubmit={(e) => void handleApplyCoupon(e)}>
              <div className="sub-coupon-head">
                <strong>🎁 {t("sub.couponTitle", "Have a gift card or coupon code?")}</strong>
                <span>{t("sub.couponSub", "Apply before upgrading to {plan}", { plan: paidPlan.name })}</span>
              </div>
              <div className="sub-coupon-row">
                <input
                  type="text"
                  className="sub-coupon-input"
                  placeholder={t("sub.couponPlaceholder", "Enter voucher or coupon code")}
                  aria-label="Gift card or coupon code"
                  value={couponInput}
                  maxLength={64}
                  disabled={couponBusy}
                  onChange={(e) => {
                    setCouponInput(e.target.value.toUpperCase());
                    if (couponError) setCouponError(null);
                    if (appliedCoupon) setAppliedCoupon(null);
                  }}
                />
                {appliedCoupon ? (
                  <button
                    type="button"
                    className="secondary-button sub-coupon-btn"
                    onClick={handleClearCoupon}
                  >
                    {t("sub.couponRemove", "Remove")}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="primary-button sub-coupon-btn"
                    disabled={couponBusy || !couponInput.trim()}
                  >
                    {couponBusy ? t("sub.couponChecking", "Checking…") : t("sub.couponApply", "Apply")}
                  </button>
                )}
              </div>
              {couponError && (
                <p className="sub-coupon-msg is-error" role="alert">
                  {couponError}
                </p>
              )}
              {appliedCoupon && (
                <div className="sub-coupon-msg is-ok" role="status">
                  <span>
                    ✓ <strong>{appliedCoupon.code}</strong> applied —{" "}
                    {appliedCoupon.is_free_after_discount
                      ? "100% off! Payable amount is ₹0."
                      : `you save ${formatInrShort(appliedCoupon.discount_amount_inr)} (payable: ${formatInrShort(appliedCoupon.final_amount_inr)}).`}
                  </span>
                </div>
              )}
            </form>
          )}

          {loading && plans.length === 0 && <div className="ds-platform-state">Loading plans…</div>}
          {error && plans.length === 0 && <div className="inline-alert" role="alert">{error}</div>}

          {plans.length > 0 && (
            <div className="sub-cards-grid">
              {plans.map((plan) => {
                const isCurrent = plan.slug === currentSlug;
                const isPopular = plan.slug === "plus";
                const isPro = plan.slug === "pro";
                const cleanBadge =
                  plan.badge && !/soon/i.test(plan.badge) ? plan.badge : isPro ? "Best Value" : "";
                return (
                  <article
                    key={plan.id}
                    className={`sub-card${isPopular ? " is-popular" : ""}${isPro ? " is-pro" : ""}${isCurrent ? " is-current" : ""}`}
                  >
                    <div className="sub-card-top">
                      <div className="sub-card-title-row">
                        <h3>{plan.name}</h3>
                        {isCurrent ? (
                          <span className="sub-badge is-current">{t("sub.currentPlan", "Current Plan")}</span>
                        ) : cleanBadge ? (
                          <span className={`sub-badge${isPopular ? " is-popular" : isPro ? " is-pro" : ""}`}>
                            {cleanBadge === "Best Value" ? t("sub.bestValue", "Best Value") : cleanBadge}
                          </span>
                        ) : null}
                      </div>
                      <p className="sub-tagline">{plan.tagline}</p>

                      <div className="sub-price-row">
                        {isPro && appliedCoupon ? (
                          <>
                            <span className="sub-price-strike">
                              ₹{Math.round(plan.price_inr)}
                            </span>
                            <span className="sub-price is-discounted">
                              {formatInrShort(appliedCoupon.final_amount_inr)}
                            </span>
                          </>
                        ) : (
                          <span className="sub-price">
                            ₹{Math.round(plan.price_inr)}
                          </span>
                        )}
                        <span className="sub-period">/ {plan.billing_period}</span>
                      </div>
                      {isPro && appliedCoupon && (
                        <span className="sub-coupon-savings-tag">
                          {appliedCoupon.is_free_after_discount
                            ? `Free with gift card ${appliedCoupon.code}`
                            : `Save ${formatInrShort(appliedCoupon.discount_amount_inr)} with ${appliedCoupon.code}`}
                        </span>
                      )}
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
                            : `Up to ${plan.max_groups} groups`}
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
                        ? t("common.loading", "Please wait…")
                        : isCurrent
                          ? `✓ ${t("sub.currentPlan", "Current Plan")}`
                          : isPro
                            ? appliedCoupon?.is_free_after_discount
                              ? t("sub.redeemFreeBtn", "Redeem {plan} Free (Gift Card)", { plan: plan.name })
                              : appliedCoupon
                                ? t("sub.upgradeBtn", "Upgrade to {plan} ({price}/{period})", {
                                    plan: plan.name,
                                    price: formatInrShort(appliedCoupon.final_amount_inr),
                                    period: plan.billing_period,
                                  })
                                : t("sub.upgradeBtn", "Upgrade to {plan} ({price}/{period})", {
                                    plan: plan.name,
                                    price: `₹${Math.round(plan.price_inr)}`,
                                    period: plan.billing_period,
                                  })
                            : t("sub.switchBtn", "Switch to {plan}", { plan: plan.name })}
                    </button>

                    <ul className="sub-feature-list">
                      {plan.features.map((feat, idx) => {
                        const cleanValue = String(feat.value || "")
                          .replace(/\s*\(Soon\)/gi, "")
                          .replace(/^Coming Soon$/i, feat.included ? "Included" : "Pro")
                          .replace(/^Roadmap$/i, feat.included ? "Included" : "Pro");
                        return (
                          <li key={idx} className={feat.included ? "is-yes" : "is-no"}>
                            <span className="sub-tick" aria-hidden="true">
                              {feat.included ? "✓" : "—"}
                            </span>
                            <span className="sub-feat-label">{feat.label}</span>
                            <span className="sub-feat-val">{cleanValue}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            {t("sub.footerNote", "No credit card required · Free & Plus stay ₹0 during Beta · Cancel anytime once live.")}
          </span>
          <button type="button" className="secondary-button" onClick={onClose}>
            {t("common.close", "Close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
