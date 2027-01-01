import { createPortal } from "react-dom";
import { NavLink } from "react-router-dom";
import { useSession } from "../../app/SessionContext";
import { useTheme } from "../../app/ThemeContext";
import { LANGUAGE_OPTIONS, useI18n } from "../../i18n/I18nContext";
import type { PlatformModalRequest } from "../../features/platform/GlobalSearchModal";

export type MobileNavEntry = {
  key: string;
  label: string;
  to: string;
  icon: string;
  description: string;
};

export type MobileModuleGroup = {
  id: string;
  label: string;
  icon: string;
  items: MobileNavEntry[];
};

type MobileMoreSheetProps = {
  open: boolean;
  onClose: () => void;
  moduleGroups: MobileModuleGroup[];
  planName: string;
  settingsRoute: string;
  complaintsEnabled: boolean;
  aiEnabled: boolean;
  onOpenFeedback: () => void;
  onOpenModal: (req: PlatformModalRequest) => void;
  onOpenBulkImport: () => void;
  onOpenReport: () => void;
  onSignOut: () => void;
};

export function MobileMoreSheet({
  open,
  onClose,
  moduleGroups,
  planName,
  settingsRoute,
  complaintsEnabled,
  aiEnabled,
  onOpenFeedback,
  onOpenModal,
  onOpenBulkImport,
  onOpenReport,
  onSignOut,
}: MobileMoreSheetProps) {
  const { user } = useSession();
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useI18n();

  if (!open) return null;

  const pct = user?.profile_completion?.percentage ?? 0;

  const openAiAssistant = () => {
    onClose();
    window.dispatchEvent(new CustomEvent("app:open-ai"));
  };

  const openCalculator = () => {
    onClose();
    window.dispatchEvent(new CustomEvent("app:open-calculator"));
  };

  return createPortal(
    <>
      <div className="mbn-sheet-backdrop" aria-hidden="true" onClick={onClose} />
      <section
        className="mbn-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="More navigation and settings"
      >
        <div className="mbn-sheet-handle-wrap" onClick={onClose}>
          <span className="mbn-sheet-handle" aria-hidden="true" />
        </div>

        <div className="mbn-sheet-head">
          <NavLink className="mbn-profile-card" to={settingsRoute} onClick={onClose}>
            <span className="mbn-profile-avatar" aria-hidden="true">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt="" />
              ) : (
                (user?.display_name ?? "U").slice(0, 1).toUpperCase()
              )}
            </span>
            <div className="mbn-profile-copy">
              <strong>{user?.display_name ?? "Account"}</strong>
              <div className="mbn-profile-meta">
                {user?.display_id && <span className="display-id-pill">{user.display_id}</span>}
                <span className="menu-plan-pill">{planName}</span>
                {user?.profile_completion && (
                  <span className="mbn-pct-pill">
                    {t("profile.completion", `Profile ${pct}%`, { pct })}
                  </span>
                )}
              </div>
              {user?.profile_completion && (
                <div className="mbn-pct-track" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                </div>
              )}
            </div>
            <span className="mbn-profile-chevron" aria-hidden="true">›</span>
          </NavLink>
          <button
            type="button"
            className="icon-close-button mbn-sheet-close"
            aria-label="Close menu"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="mbn-sheet-scroll">
          {/* Quick Smart Tools */}
          <div className="mbn-section">
            <h3 className="mbn-section-title">{t("mobileNav.quickTools", "Quick Tools")}</h3>
            <div className="mbn-tools-grid">
              {aiEnabled && (
                <button type="button" className="mbn-tool-tile is-ai" onClick={openAiAssistant}>
                  <span className="mbn-tool-icon" aria-hidden="true">✦</span>
                  <span>{t("mobileNav.aiHelp", "AI Help")}</span>
                </button>
              )}
              <button type="button" className="mbn-tool-tile" onClick={openCalculator}>
                <span className="mbn-tool-icon" aria-hidden="true">🧮</span>
                <span>{t("mobileNav.calc", "Calc")}</span>
              </button>
              <button
                type="button"
                className="mbn-tool-tile"
                onClick={() => onOpenModal({ type: "lifestyle" })}
              >
                <span className="mbn-tool-icon" aria-hidden="true">₹</span>
                <span>{t("mobileNav.spendCheck", "Spend?")}</span>
              </button>
              <button
                type="button"
                className="mbn-tool-tile"
                onClick={() => {
                  onClose();
                  onOpenBulkImport();
                }}
              >
                <span className="mbn-tool-icon" aria-hidden="true">📄</span>
                <span>{t("mobileNav.import", "Import")}</span>
              </button>
            </div>
          </div>

          {/* All App Modules (icon grid, PhonePe / mobile-app style) */}
          {moduleGroups.map((group) => (
            <div className="mbn-section" key={group.id}>
              <h3 className="mbn-section-title">
                <span aria-hidden="true">{group.icon}</span>
                <span>{group.label}</span>
              </h3>
              <div className="mbn-module-grid">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={onClose}
                    className={({ isActive }) => `mbn-module-tile${isActive ? " is-active" : ""}`}
                  >
                    <span className="mbn-module-icon" aria-hidden="true">{item.icon}</span>
                    <span className="mbn-module-label">{item.label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          ))}

          {/* Plans & Pro Briefings */}
          <div className="mbn-section">
            <h3 className="mbn-section-title">{t("mobileNav.plansNews", "Membership & News")}</h3>
            <div className="mbn-list-card">
              <button
                type="button"
                className="fuse-dropdown-item"
                onClick={() => onOpenModal({ type: "plans" })}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">💎</span>
                <span className="fuse-dropdown-copy">
                  <strong>
                    {t("profile.subscriptions", "Subscription & Plans")} <span className="menu-plan-pill">{planName}</span>
                  </strong>
                  <span>{t("profile.subscriptionsDesc", "Compare Free, Plus & Pro limits")}</span>
                </span>
              </button>
              <NavLink className="fuse-dropdown-item" to="/blogs" onClick={onClose}>
                <span className="fuse-dropdown-icon" aria-hidden="true">📰</span>
                <span className="fuse-dropdown-copy">
                  <strong>
                    {t("profile.blogs", "Finance Pulse Blogs")} <span className="menu-plan-pill is-pro">Pro</span>
                  </strong>
                  <span>{t("profile.blogsDesc", "Inflation, GST, tax & RBI alerts")}</span>
                </span>
              </NavLink>
            </div>
          </div>

          {/* Info & Help 2x2 grid */}
          <div className="mbn-section">
            <div className="profile-pop-tiles">
              <button
                className="profile-tile-btn"
                type="button"
                title={t("profile.releaseNotes", "Release Notes")}
                onClick={() => onOpenModal({ type: "release_notes" })}
              >
                <span aria-hidden="true">🚀</span>
                <span>{t("profile.tileUpdates", "Updates")}</span>
              </button>
              <button
                className="profile-tile-btn"
                type="button"
                title={t("profile.faqs", "FAQs & Help")}
                onClick={() => onOpenModal({ type: "faqs" })}
              >
                <span aria-hidden="true">❓</span>
                <span>{t("profile.tileFaqs", "FAQs")}</span>
              </button>
              <button
                className="profile-tile-btn"
                type="button"
                title={t("profile.about", "About Finubria")}
                onClick={() => onOpenModal({ type: "about" })}
              >
                <span aria-hidden="true">ℹ</span>
                <span>{t("profile.tileAbout", "About")}</span>
              </button>
              <button
                className="profile-tile-btn"
                type="button"
                title={t("profile.terms", "Terms & Conditions")}
                onClick={() => onOpenModal({ type: "terms" })}
              >
                <span aria-hidden="true">📜</span>
                <span>{t("profile.tileTerms", "Terms")}</span>
              </button>
            </div>
          </div>

          {/* Language + Theme row */}
          <div className="mbn-prefs-row">
            <div className="profile-lang-row" role="group" aria-label={t("profile.language", "Language")}>
              <span className="profile-lang-label">🌐 {t("profile.language", "Language")}</span>
              <div className="profile-lang-pills">
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    className={`profile-lang-pill${language === opt.code ? " is-active" : ""}`}
                    onClick={() => setLanguage(opt.code)}
                    title={opt.label}
                  >
                    {opt.code.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              className="mbn-theme-chip"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            >
              <span aria-hidden="true">{theme === "light" ? "🌙" : "☀️"}</span>
              <span>{theme === "light" ? t("settings.dark", "Dark") : t("settings.light", "Light")}</span>
            </button>
          </div>

          {/* Feedback / Report */}
          <div className="profile-pop-foot-row">
            <button
              className="profile-foot-chip"
              type="button"
              onClick={() => {
                onClose();
                onOpenFeedback();
              }}
            >
              <span aria-hidden="true">💬</span> {t("profile.feedback", "Feedback")}
            </button>
            {complaintsEnabled && (
              <button
                className="profile-foot-chip"
                type="button"
                onClick={() => {
                  onClose();
                  onOpenReport();
                }}
              >
                <span aria-hidden="true">⚑</span> {t("profile.report", "Report")}
              </button>
            )}
          </div>

          <button
            className="profile-signout-btn"
            type="button"
            onClick={() => {
              onClose();
              onSignOut();
            }}
          >
            <span aria-hidden="true">↪</span> {t("profile.signOut", "Sign out")}
          </button>
        </div>
      </section>
    </>,
    document.body,
  );
}
