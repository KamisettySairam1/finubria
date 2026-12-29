import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n/I18nContext";
import { useSession } from "../../app/SessionContext";
import { useCustomAlert } from "../../components/ui/CustomAlertService";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import { acceptTerms, fetchInfoSection, type AppInfoResponse } from "./api";

type Props = {
  open: boolean;
  sectionKey: "about" | "terms";
  onClose: () => void;
  /** Optional handler used on Signup (/register) before the user is signed in. */
  onAcceptOverride?: () => void;
  isAcceptedOverride?: boolean;
};

type HighlightCard = {
  icon?: string;
  label?: string;
  value?: string;
};

export function ContentInfoModal({
  open,
  sectionKey,
  onClose,
  onAcceptOverride,
  isAcceptedOverride,
}: Props) {
  const { language, t, trDb } = useI18n();
  const { csrfToken, user, refresh } = useSession();
  const { showAlert } = useCustomAlert();
  const [data, setData] = useState<AppInfoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useModalScrollLock(open, onClose);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchInfoSection(sectionKey, language, ctrl.signal)
      .then(setData)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load content.");
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open, sectionKey, language]);

  async function handleAccept() {
    if (!csrfToken) return;
    setAccepting(true);
    try {
      const res = await acceptTerms(csrfToken);
      setData((curr) =>
        curr
          ? {
              ...curr,
              accepted_by_user: true,
              accepted_version: res.version,
              accepted_at: res.accepted_at,
            }
          : curr,
      );
      showAlert(res.detail, "success");
      await refresh();
    } catch (err: unknown) {
      showAlert(
        err instanceof Error ? err.message : "Could not record acceptance.",
        "error",
      );
    } finally {
      setAccepting(false);
    }
  }

  if (!open) return null;

  const meta = (data?.metadata || {}) as Record<string, unknown>;
  const partnerName = String(meta.partner_name || "Yukti Genesis");
  const partnerUrl = String(meta.partner_url || "https://yuktigenesis.com/");
  const partnerLabel = String(meta.partner_label || t("about.partner", "Partnered by"));
  const partnerTagline = String(meta.partner_tagline || "");
  const supportEmail = String(meta.support_email || "");
  const appVersion = String(meta.app_version || "");
  const highlights = Array.isArray(meta.highlights)
    ? (meta.highlights as HighlightCard[])
    : [];

  return createPortal(
    <div
      className="ds-modal-backdrop ds-platform-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="info-modal-title"
      onClick={onClose}
    >
      <div className="ds-modal ds-platform-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ds-platform-header">
          <div>
            <span className="ds-platform-eyebrow">
              {sectionKey === "about" ? "ℹ ABOUT" : "📜 LEGAL & SAFETY"}
              {data?.version ? ` · v${data.version}` : ""}
            </span>
            <h2 id="info-modal-title">
              {data
                ? trDb("app_info", sectionKey, "title", data.title)
                : sectionKey === "about"
                  ? "About DhanSetu"
                  : "Terms & Conditions"}
            </h2>
            {data?.subtitle && (
              <p>{trDb("app_info", sectionKey, "subtitle", data.subtitle)}</p>
            )}
          </div>
          <button
            className="icon-close-button"
            type="button"
            aria-label={t("common.close", "Close")}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="ds-platform-body">
          {loading && <div className="ds-platform-state">{t("common.loading", "Loading…")}</div>}
          {error && <div className="inline-alert" role="alert">{error}</div>}

          {!loading && !error && data && (
            <>
              {sectionKey === "about" && highlights.length > 0 && (
                <div className="info-highlights-grid">
                  {highlights.map((card, i) => (
                    <div key={i} className="info-highlight-card">
                      <span className="info-highlight-icon" aria-hidden="true">{card.icon || "◈"}</span>
                      <div>
                        <strong>{card.label}</strong>
                        <span>{card.value}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="info-sections-list">
                {data.sections.map((block, idx) => (
                  <section
                    key={idx}
                    className={`info-section-block${block.highlight ? " is-highlighted" : ""}`}
                  >
                    <h3>{block.heading}</h3>
                    <p>{block.body}</p>
                  </section>
                ))}
              </div>

              <div className="info-partner-card">
                <div>
                  <span className="info-partner-label">{partnerLabel}</span>
                  <a
                    href={partnerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="info-partner-link"
                  >
                    {partnerName} ↗
                  </a>
                  {partnerTagline && <p>{partnerTagline}</p>}
                </div>
                {appVersion && <span className="rn-version-pill">{appVersion}</span>}
              </div>

              {supportEmail && (
                <p className="info-support-line">
                  Support & questions: <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
                  {data.effective_date ? ` · Effective ${data.effective_date}` : ""}
                </p>
              )}
            </>
          )}
        </div>

        <div className="ds-platform-footer">
          {sectionKey === "terms" && onAcceptOverride ? (
            <div className="terms-accept-row">
              {isAcceptedOverride ? (
                <span className="terms-accepted-pill">
                  ✓ {data ? t("terms.acceptedBadge", "Accepted v{version}", { version: data.version }) : "Accepted"}
                </span>
              ) : (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    onAcceptOverride();
                    onClose();
                  }}
                >
                  {t("terms.acceptButton", "I accept Terms & Conditions")}
                </button>
              )}
            </div>
          ) : sectionKey === "terms" && data && user ? (
            <div className="terms-accept-row">
              {data.accepted_by_user ? (
                <span className="terms-accepted-pill">
                  ✓ {t("terms.acceptedBadge", "Accepted v{version}", { version: data.version })}
                  {data.accepted_at ? ` · ${data.accepted_at.slice(0, 10)}` : ""}
                </span>
              ) : (
                <button
                  type="button"
                  className="primary-button"
                  disabled={accepting}
                  onClick={() => void handleAccept()}
                >
                  {accepting ? "Saving…" : t("terms.acceptButton", "I accept Terms & Conditions")}
                </button>
              )}
            </div>
          ) : (
            <span className="ds-platform-foot-note">
              {partnerName} · DhanSetu
            </span>
          )}
          <button type="button" className="secondary-button" onClick={onClose}>
            {t("common.close", "Close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
