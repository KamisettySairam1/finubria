import { NavLink, useLocation } from "react-router-dom";
import { useFeatureConfig } from "../../app/FeatureConfigContext";
import { useI18n } from "../../i18n/I18nContext";

type MobileBottomNavProps = {
  moreOpen: boolean;
  onToggleMore: () => void;
  onOpenQuickAdd: () => void;
};

export function MobileBottomNav({
  moreOpen,
  onToggleMore,
  onOpenQuickAdd,
}: MobileBottomNavProps) {
  const { isEnabled, getMeta } = useFeatureConfig();
  const { t } = useI18n();
  const { pathname } = useLocation();

  const overviewRoute = String(getMeta("overview").route || "/overview");
  const overviewEnabled = isEnabled("overview");

  const hasTransactions = isEnabled("transactions");
  const activityRoute = hasTransactions ? "/transactions" : "/personal-finance";
  const activityLabel = hasTransactions
    ? t("mobileNav.activity", "Activity")
    : t("mobileNav.finance", "Finance");

  const hasLoans = isEnabled("loans");
  const thirdRoute = hasLoans ? "/loans" : "/reports";
  const thirdLabel = hasLoans
    ? t("mobileNav.loans", "Loans")
    : t("mobileNav.reports", "Reports");

  const isHomeActive = !moreOpen && (pathname === overviewRoute || pathname === "/");
  const isActivityActive = !moreOpen && pathname.startsWith(activityRoute);
  const isThirdActive = !moreOpen && pathname.startsWith(thirdRoute);
  const isMoreActive = moreOpen || (!isHomeActive && !isActivityActive && !isThirdActive);

  return (
    <nav className="mbn-bar" aria-label="Mobile bottom navigation">
      {overviewEnabled ? (
        <NavLink
          to={overviewRoute}
          end
          className={`mbn-item${isHomeActive ? " is-active" : ""}`}
          aria-current={isHomeActive ? "page" : undefined}
        >
          <span className="mbn-icon-wrap" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth={isHomeActive ? "2.3" : "1.9"} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5.5 9.5V20a1 1 0 0 0 1 1h3.8v-5.5a1 1 0 0 1 1-1h1.4a1 1 0 0 1 1 1V21h3.8a1 1 0 0 0 1-1V9.5" />
            </svg>
          </span>
          <span className="mbn-label">{t("nav.overview", "Home")}</span>
        </NavLink>
      ) : (
        <span className="mbn-spacer" aria-hidden="true" />
      )}

      <NavLink
        to={activityRoute}
        className={`mbn-item${isActivityActive ? " is-active" : ""}`}
        aria-current={isActivityActive ? "page" : undefined}
      >
        <span className="mbn-icon-wrap" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth={isActivityActive ? "2.3" : "1.9"} strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 4h10a2 2 0 0 1 2 2v14l-3-2-2 2-2-2-2 2-2-2-3 2V6a2 2 0 0 1 2-2Z" />
            <path d="M9 9h6" />
            <path d="M9 13h4" />
          </svg>
        </span>
        <span className="mbn-label">{activityLabel}</span>
      </NavLink>

      <div className="mbn-center-slot">
        <button
          type="button"
          className="mbn-add-btn"
          aria-label="Quick Add transaction, loan, asset, or reminder"
          onClick={onOpenQuickAdd}
        >
          <span className="mbn-add-circle" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
              <path d="M12 5v14" />
              <path d="M5 12h14" />
            </svg>
          </span>
          <span className="mbn-label">{t("mobileNav.add", "Add")}</span>
        </button>
      </div>

      <NavLink
        to={thirdRoute}
        className={`mbn-item${isThirdActive ? " is-active" : ""}`}
        aria-current={isThirdActive ? "page" : undefined}
      >
        <span className="mbn-icon-wrap" aria-hidden="true">
          {hasLoans ? (
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth={isThirdActive ? "2.3" : "1.9"} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 10h18" />
              <path d="M4 10 12 4l8 6" />
              <path d="M6 10v8" />
              <path d="M10 10v8" />
              <path d="M14 10v8" />
              <path d="M18 10v8" />
              <path d="M3 20h18" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth={isThirdActive ? "2.3" : "1.9"} strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 19V5" />
              <path d="M4 19h16" />
              <path d="M8 15v-4" />
              <path d="M12 15V8" />
              <path d="M16 15v-6" />
            </svg>
          )}
        </span>
        <span className="mbn-label">{thirdLabel}</span>
      </NavLink>

      <button
        type="button"
        className={`mbn-item${isMoreActive ? " is-active" : ""}`}
        aria-expanded={moreOpen}
        aria-label={t("mobileNav.more", "More menu")}
        onClick={onToggleMore}
      >
        <span className="mbn-icon-wrap" aria-hidden="true">
          {moreOpen ? (
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
              <path d="m6 6 12 12" />
              <path d="m18 6-12 12" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth={isMoreActive ? "2.3" : "1.9"} strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
              <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
              <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
              <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
            </svg>
          )}
        </span>
        <span className="mbn-label">{t("mobileNav.more", "More")}</span>
      </button>
    </nav>
  );
}
