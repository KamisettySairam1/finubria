import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import SvgIcon from "@mui/material/SvgIcon";
import { useFeatureConfig } from "../../app/FeatureConfigContext";
import { useSession } from "../../app/SessionContext";
import { useTheme } from "../../app/ThemeContext";
import { LANGUAGE_OPTIONS, useI18n } from "../../i18n/I18nContext";
import { useModalScrollLock } from "../ui/useModalScrollLock";
import { AppTooltip } from "../ui/Tooltip";
import { useReport } from "../../features/complaints/ReportModal";
import { NotificationsMenu } from "../../features/notifications/NotificationsMenu";
import { fetchMySubscription } from "../../features/subscriptions/api";
import type { PlatformModalRequest } from "../../features/platform/GlobalSearchModal";

// Lazy-load heavy popups so initial shell bundle stays lightweight
const LifestyleSimulatorModal = lazy(() =>
  import("../ui/LifestyleSimulatorModal").then((m) => ({ default: m.LifestyleSimulatorModal })),
);
const ReleaseNotesModal = lazy(() =>
  import("../../features/platform/ReleaseNotesModal").then((m) => ({ default: m.ReleaseNotesModal })),
);
const ContentInfoModal = lazy(() =>
  import("../../features/platform/ContentInfoModal").then((m) => ({ default: m.ContentInfoModal })),
);
const FaqModal = lazy(() =>
  import("../../features/platform/FaqModal").then((m) => ({ default: m.FaqModal })),
);
const GlobalSearchModal = lazy(() =>
  import("../../features/platform/GlobalSearchModal").then((m) => ({ default: m.GlobalSearchModal })),
);
const QuickAddModal = lazy(() =>
  import("../ui/QuickAddModal").then((m) => ({ default: m.QuickAddModal })),
);
const BulkImportModal = lazy(() =>
  import("../../features/transactions/BulkImportModal").then((m) => ({ default: m.BulkImportModal })),
);
const SubscriptionsModal = lazy(() =>
  import("../../features/subscriptions/SubscriptionsModal").then((m) => ({ default: m.SubscriptionsModal })),
);

type NavEntry = {
  key: string;
  label: string;
  to: string;
  icon: string;
  description: string;
};

type ModuleGroup = {
  id: string;
  label: string;
  icon: string;
  order: number;
  items: NavEntry[];
};

const MODULE_ORDER = ["finance", "lending", "community", "tools"];
const DEFAULT_MODULE_LABELS: Record<string, string> = {
  finance: "Finance",
  lending: "Lending & Recovery",
  community: "Community",
  tools: "Tools",
};
const DEFAULT_MODULE_ICONS: Record<string, string> = {
  finance: "₹",
  lending: "▤",
  community: "◈",
  tools: "◷",
};

const FEEDBACK_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSfaZq2cz_gZ7JdQI-3QuQgtv4hUh8uQTVwh51BBMm1CdyoIXw/viewform?usp=publish-editor";

export function HeaderNav() {
  const { user, logout } = useSession();
  const { features, isEnabled, getMeta, getLabel } = useFeatureConfig();
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useI18n();
  const { openReport } = useReport();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [lifestyleOpen, setLifestyleOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [releaseHighlight, setReleaseHighlight] = useState<string | undefined>();
  const [infoModalKey, setInfoModalKey] = useState<"about" | "terms" | null>(null);
  const [faqOpen, setFaqOpen] = useState(false);
  const [faqHighlight, setFaqHighlight] = useState<string | undefined>();
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [planName, setPlanName] = useState("Plus");
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const loadPlan = () => {
      void fetchMySubscription().then(
        (res) => {
          if (active && res?.plan?.name) setPlanName(res.plan.name);
        },
        () => {
          // keep fallback label on transient error
        },
      );
    };
    loadPlan();
    window.addEventListener("dhansetu:sync-tick", loadPlan);
    return () => {
      active = false;
      window.removeEventListener("dhansetu:sync-tick", loadPlan);
    };
  }, [user]);

  const closeMobile = useCallback(() => setMobileOpen(false), []);
  useModalScrollLock(mobileOpen, closeMobile);

  const handleOpenPlatformModal = useCallback((req: PlatformModalRequest) => {
    setOpenMenu(null);
    setMobileOpen(false);
    if (req.type === "release_notes") {
      setReleaseHighlight(req.highlight);
      setReleaseOpen(true);
    } else if (req.type === "about") {
      setInfoModalKey("about");
    } else if (req.type === "terms") {
      setInfoModalKey("terms");
    } else if (req.type === "faqs") {
      setFaqHighlight(req.highlight);
      setFaqOpen(true);
    } else if (req.type === "lifestyle") {
      setLifestyleOpen(true);
    } else if (req.type === "plans") {
      setPlansOpen(true);
    }
  }, []);

  // Ctrl+K / Cmd+K opens Global Search; Alt+N opens Universal Quick Add
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpenMenu(null);
        setSearchOpen((curr) => !curr);
      } else if (event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setOpenMenu(null);
        setQuickAddOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const brandMeta = getMeta("brand");
  const brandName = String(brandMeta.display_name || "DhanSetu");
  const brandMark = String(brandMeta.mark || brandName.slice(0, 1).toUpperCase() || "D");
  const overviewMeta = getMeta("overview");
  const overviewLabel = getLabel("overview", "Overview");
  const overviewRoute = String(overviewMeta.route || "/overview");
  const overviewIcon = String(overviewMeta.icon || "⌂");
  const settingsMeta = getMeta("settings");
  const complaintsEnabled = isEnabled("complaints");
  const notificationsEnabled = isEnabled("notifications");

  const moduleGroups = useMemo<ModuleGroup[]>(() => {
    const groups = new Map<string, ModuleGroup>();
    const entries = Object.values(features)
      .filter(
        (item) =>
          item.is_enabled &&
          MODULE_ORDER.includes(item.module_key) &&
          typeof item.config.route === "string" &&
          item.config.route.trim().length > 0,
      )
      .sort((a, b) => a.sort_order - b.sort_order);

    for (const entry of entries) {
      const groupId = entry.module_key;
      const existing = groups.get(groupId);
      const navItem: NavEntry = {
        key: entry.feature_key,
        label: String(entry.config.display_name || entry.feature_key),
        to: String(entry.config.route),
        icon: String(entry.config.icon || "•"),
        description: String(entry.config.description || ""),
      };
      if (existing) {
        existing.items.push(navItem);
      } else {
        groups.set(groupId, {
          id: groupId,
          label: String(entry.config.module_label || DEFAULT_MODULE_LABELS[groupId] || groupId),
          icon: String(entry.config.module_icon || DEFAULT_MODULE_ICONS[groupId] || "•"),
          order: MODULE_ORDER.indexOf(groupId),
          items: [navItem],
        });
      }
    }

    return Array.from(groups.values()).sort((a, b) => a.order - b.order);
  }, [features]);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  async function handleSignOut() {
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch {
      // handled cleanly by context
    }
  }

  return (
    <>
      <header className="fuse-header" ref={navRef}>
      <div className="fuse-header-left">
        <button
          className="header-icon-btn fuse-mobile-toggle"
          type="button"
          aria-label="Toggle navigation menu"
          onClick={() => setMobileOpen((curr) => !curr)}
        >
          {mobileOpen ? "×" : "☰"}
        </button>

        <NavLink className="fuse-brand" to={overviewRoute} aria-label={`${brandName} home`}>
          <span className="brand-mark">{brandMark}</span>
          <span>{brandName}</span>
        </NavLink>

        <nav className="fuse-nav" aria-label="Main navigation">
          {isEnabled("overview") && (
            <NavLink
              className={({ isActive }) => `fuse-nav-link${isActive ? " active" : ""}`}
              to={overviewRoute}
              end
            >
              <span className="fuse-nav-icon" aria-hidden="true">{overviewIcon}</span>
              <span>{overviewLabel}</span>
            </NavLink>
          )}

          {moduleGroups.map((group) => {
            const isGroupActive = group.items.some((item) => pathname.startsWith(item.to));
            const isOpen = openMenu === group.id;
            return (
              <div className="fuse-module-wrap" key={group.id}>
                <button
                  type="button"
                  className={`fuse-module-trigger${isGroupActive ? " active" : ""}${isOpen ? " open" : ""}`}
                  aria-expanded={isOpen}
                  onClick={() => setOpenMenu((curr) => (curr === group.id ? null : group.id))}
                >
                  <span className="fuse-nav-icon" aria-hidden="true">{group.icon}</span>
                  <span>{group.label}</span>
                  <span className="fuse-chevron" aria-hidden="true">▾</span>
                </button>
                {isOpen && (
                  <div className="fuse-dropdown" role="menu">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        role="menuitem"
                        className={({ isActive }) => `fuse-dropdown-item${isActive ? " active" : ""}`}
                      >
                        <span className="fuse-dropdown-icon" aria-hidden="true">{item.icon}</span>
                        <span className="fuse-dropdown-copy">
                          <strong>{item.label}</strong>
                          <span>{item.description}</span>
                        </span>
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="fuse-header-right">
        <AppTooltip content="Quick Add anything (Alt+N)" delayMs={450}>
          <button
            className="header-quick-add-btn"
            type="button"
            aria-label="Quick Add transaction, loan, asset, or reminder"
            onClick={() => {
              setOpenMenu(null);
              setQuickAddOpen(true);
            }}
          >
            <span aria-hidden="true">+</span>
            <span className="header-quick-add-label">Add</span>
          </button>
        </AppTooltip>

        <AppTooltip content={`${t("nav.search", "Search")} (Ctrl+K)`} delayMs={450}>
          <button
            className="header-icon-btn header-search-btn"
            type="button"
            aria-label={t("search.title", "Global Search")}
            onClick={() => {
              setOpenMenu(null);
              setSearchOpen(true);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
          </button>
        </AppTooltip>

        <AppTooltip content={t("nav.lifestyleCheck", "Lifestyle Spend Check")} delayMs={600}>
          <button
            className="header-icon-btn header-lifestyle-btn"
            type="button"
            aria-label="Open Monthly Lifestyle Spend Check"
            onClick={() => {
              setOpenMenu(null);
              setLifestyleOpen(true);
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              <path d="M21 12h-6a2 2 0 0 0 0 4h6v-4Z" />
              <path d="M8 10h4" />
              <path d="M8 14h2" />
            </svg>
          </button>
        </AppTooltip>

        {notificationsEnabled && <NotificationsMenu />}

        <button
          className="header-icon-btn"
          type="button"
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          onClick={toggleTheme}
        >
          {theme === "light" ? (
            <SvgIcon aria-hidden="true" viewBox="0 0 24 24" style={{ width: 17, height: 17 }}>
              <path d="M9.37 5.51c-.18.62-.28 1.3-.28 1.99 0 4.06 3.3 7.36 7.36 7.36.68 0 1.34-.09 1.97-.27-1.15 2.13-3.39 3.59-5.97 3.59-3.86 0-7-3.14-7-7 0-2.58 1.45-4.83 3.92-5.67zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10c4.92 0 9.02-3.56 9.84-8.25A7.5 7.5 0 0 1 12 2z" />
            </SvgIcon>
          ) : (
            <SvgIcon aria-hidden="true" viewBox="0 0 24 24" style={{ width: 17, height: 17 }}>
              <path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm-1-5h2v3h-2zm0 17h2v3h-2zM2 11h3v2H2zm17 0h3v2h-3zM4.93 4.93l1.41-1.41 2.12 2.12-1.41 1.41zm10.61 10.61 1.41-1.41 2.12 2.12-1.41 1.41zM3.52 18.07l2.12-2.12 1.41 1.41-2.12 2.12zm10.61-10.61 2.12-2.12 1.41 1.41-2.12 2.12z" />
            </SvgIcon>
          )}
        </button>

        <div className="fuse-module-wrap">
          <button
            className="header-profile-btn"
            type="button"
            aria-expanded={openMenu === "profile"}
            onClick={() => setOpenMenu((curr) => (curr === "profile" ? null : "profile"))}
          >
            <span className="header-avatar" aria-hidden="true">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt="" />
              ) : (
                (user?.display_name ?? "U").slice(0, 1).toUpperCase()
              )}
            </span>
            <span className="header-profile-name">{user?.display_name ?? "Account"}</span>
            <span className="fuse-chevron" aria-hidden="true">▾</span>
          </button>

          {openMenu === "profile" && (
            <div className="fuse-dropdown right profile-popover" role="menu">
              <div className="profile-pop-head">
                <span className="profile-pop-avatar" aria-hidden="true">
                  {user?.avatar_url ? (
                    <img src={user.avatar_url} alt="" />
                  ) : (
                    (user?.display_name ?? "U").slice(0, 1).toUpperCase()
                  )}
                </span>
                <div className="profile-pop-id">
                  <strong>{user?.display_name}</strong>
                  <div className="profile-pop-badges">
                    {user?.display_id && <span className="display-id-pill">{user.display_id}</span>}
                    {user?.profile_completion && (
                      <span className="approval-meta">
                        Profile {user.profile_completion.percentage}%
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="profile-pop-group">
                <NavLink className="fuse-dropdown-item" to={String(settingsMeta.route || "/settings")} role="menuitem">
                  <span className="fuse-dropdown-icon" aria-hidden="true">{String(settingsMeta.icon || "⚙")}</span>
                  <span className="fuse-dropdown-copy">
                    <strong>{t("profile.accountSettings", getLabel("settings", "Account & KYC Settings"))}</strong>
                    <span>{t("profile.accountSettingsDesc", "Profile, security & active devices")}</span>
                  </span>
                </NavLink>
                <button
                  className="fuse-dropdown-item"
                  type="button"
                  role="menuitem"
                  onClick={() => handleOpenPlatformModal({ type: "plans" })}
                >
                  <span className="fuse-dropdown-icon" aria-hidden="true">💎</span>
                  <span className="fuse-dropdown-copy">
                    <strong>
                      Subscription &amp; Plans <span className="menu-plan-pill">{planName}</span>
                    </strong>
                    <span>Free, Plus &amp; Pro limits</span>
                  </span>
                </button>
                <NavLink
                  className="fuse-dropdown-item"
                  to="/blogs"
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                >
                  <span className="fuse-dropdown-icon" aria-hidden="true">📰</span>
                  <span className="fuse-dropdown-copy">
                    <strong>
                      Finance Pulse Blogs <span className="menu-plan-pill is-pro">Pro</span>
                    </strong>
                    <span>Inflation, GST, tax &amp; RBI alerts</span>
                  </span>
                </NavLink>
              </div>

              <div className="profile-pop-tiles" aria-label="App info and help">
                <button
                  className="profile-tile-btn"
                  type="button"
                  role="menuitem"
                  title={t("profile.releaseNotes", "Release Notes")}
                  onClick={() => handleOpenPlatformModal({ type: "release_notes" })}
                >
                  <span aria-hidden="true">🚀</span>
                  <span>{t("profile.tileUpdates", "Updates")}</span>
                </button>
                <button
                  className="profile-tile-btn"
                  type="button"
                  role="menuitem"
                  title={t("profile.faqs", "FAQs & Help")}
                  onClick={() => handleOpenPlatformModal({ type: "faqs" })}
                >
                  <span aria-hidden="true">❓</span>
                  <span>{t("profile.tileFaqs", "FAQs")}</span>
                </button>
                <button
                  className="profile-tile-btn"
                  type="button"
                  role="menuitem"
                  title={t("profile.about", "About DhanSetu")}
                  onClick={() => handleOpenPlatformModal({ type: "about" })}
                >
                  <span aria-hidden="true">ℹ</span>
                  <span>{t("profile.tileAbout", "About")}</span>
                </button>
                <button
                  className="profile-tile-btn"
                  type="button"
                  role="menuitem"
                  title={t("profile.terms", "Terms & Conditions")}
                  onClick={() => handleOpenPlatformModal({ type: "terms" })}
                >
                  <span aria-hidden="true">📜</span>
                  <span>{t("profile.tileTerms", "Terms")}</span>
                </button>
              </div>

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

              <div className="profile-pop-foot-row">
                <a
                  className="profile-foot-chip"
                  href={FEEDBACK_FORM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setOpenMenu(null)}
                >
                  <span aria-hidden="true">💬</span> Feedback
                </a>
                {complaintsEnabled && (
                  <button
                    className="profile-foot-chip"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      openReport({ targetType: "header" });
                    }}
                  >
                    <span aria-hidden="true">⚑</span> Report
                  </button>
                )}
              </div>

              <button
                className="profile-signout-btn"
                type="button"
                role="menuitem"
                onClick={() => void handleSignOut()}
              >
                <span aria-hidden="true">↪</span> {t("profile.signOut", "Sign out")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>

      {mobileOpen &&
        createPortal(
          <>
            <div
              className="fuse-mobile-backdrop"
              aria-hidden="true"
              onClick={closeMobile}
            />
            <nav className="fuse-mobile-menu" aria-label="Mobile navigation">
              <div className="fuse-mobile-header">
                <NavLink className="fuse-brand" to={overviewRoute} onClick={closeMobile}>
                  <span className="brand-mark">{brandMark}</span>
                  <span>{brandName}</span>
                </NavLink>
                <button
                  className="icon-close-button fuse-mobile-close"
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={closeMobile}
                >
                  ×
                </button>
              </div>
              {isEnabled("overview") && (
                <NavLink
                  className={({ isActive }) => `fuse-dropdown-item${isActive ? " active" : ""}`}
                  to={overviewRoute}
                  end
                  onClick={closeMobile}
                >
                  <span className="fuse-dropdown-icon" aria-hidden="true">{overviewIcon}</span>
                  <span className="fuse-dropdown-copy">
                    <strong>{overviewLabel}</strong>
                    <span>{String(overviewMeta.description || "Dashboard summary")}</span>
                  </span>
                </NavLink>
              )}
              <button
                className="fuse-dropdown-item"
                type="button"
                onClick={() => {
                  closeMobile();
                  setQuickAddOpen(true);
                }}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">⚡</span>
                <span className="fuse-dropdown-copy">
                  <strong>Quick Add Anything</strong>
                  <span>Expense, income, loan, asset, reminder</span>
                </span>
              </button>
              <button
                className="fuse-dropdown-item"
                type="button"
                onClick={() => {
                  closeMobile();
                  setBulkImportOpen(true);
                }}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">📄</span>
                <span className="fuse-dropdown-copy">
                  <strong>Bulk Import PDF / Excel / CSV</strong>
                  <span>Upload SBI/HDFC EMI statements</span>
                </span>
              </button>
              <button
                className="fuse-dropdown-item"
                type="button"
                onClick={() => {
                  closeMobile();
                  setSearchOpen(true);
                }}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">⌕</span>
                <span className="fuse-dropdown-copy">
                  <strong>{t("search.title", "Global Search")}</strong>
                  <span>{t("nav.searchPlaceholder", "Search features, FAQs, actions…")}</span>
                </span>
              </button>
              <button
                className="fuse-dropdown-item"
                type="button"
                onClick={() => {
                  closeMobile();
                  setLifestyleOpen(true);
                }}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">₹</span>
                <span className="fuse-dropdown-copy">
                  <strong>{t("nav.lifestyleCheck", "Lifestyle Spend Check")}</strong>
                  <span>{t("nav.lifestyleDesc", "Test if a spend is safe before you buy")}</span>
                </span>
              </button>
              {moduleGroups.map((group) => (
                <div key={group.id} style={{ display: "grid", gap: 4 }}>
                  <div className="nav-caption fuse-mobile-group-title">
                    <span aria-hidden="true">{group.icon}</span>
                    <span>{group.label}</span>
                  </div>
                  {group.items.map((item) => (
                    <NavLink
                      className={({ isActive }) => `fuse-dropdown-item${isActive ? " active" : ""}`}
                      key={item.to}
                      to={item.to}
                      onClick={closeMobile}
                    >
                      <span className="fuse-dropdown-icon" aria-hidden="true">{item.icon}</span>
                      <span className="fuse-dropdown-copy">
                        <strong>{item.label}</strong>
                        <span>{item.description}</span>
                      </span>
                    </NavLink>
                  ))}
                </div>
              ))}
              <div className="nav-caption fuse-mobile-group-title">
                <span aria-hidden="true">ℹ</span>
                <span>App Info & Help</span>
              </div>
              <button
                className="fuse-dropdown-item"
                type="button"
                onClick={() => handleOpenPlatformModal({ type: "plans" })}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">💎</span>
                <span className="fuse-dropdown-copy">
                  <strong>
                    Subscription &amp; Plans <span className="menu-plan-pill">{planName}</span>
                  </strong>
                  <span>Compare Free, Plus &amp; Pro limits</span>
                </span>
              </button>
              <NavLink
                className="fuse-dropdown-item"
                to="/blogs"
                onClick={closeMobile}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">📰</span>
                <span className="fuse-dropdown-copy">
                  <strong>
                    Finance Pulse Blogs <span className="menu-plan-pill is-pro">Pro</span>
                  </strong>
                  <span>Inflation, GST, tax &amp; RBI impact news</span>
                </span>
              </NavLink>
              <div className="profile-pop-tiles mobile">
                <button
                  className="profile-tile-btn"
                  type="button"
                  title={t("profile.releaseNotes", "Release Notes")}
                  onClick={() => handleOpenPlatformModal({ type: "release_notes" })}
                >
                  <span aria-hidden="true">🚀</span>
                  <span>{t("profile.tileUpdates", "Updates")}</span>
                </button>
                <button
                  className="profile-tile-btn"
                  type="button"
                  title={t("profile.faqs", "FAQs & Help")}
                  onClick={() => handleOpenPlatformModal({ type: "faqs" })}
                >
                  <span aria-hidden="true">❓</span>
                  <span>{t("profile.tileFaqs", "FAQs")}</span>
                </button>
                <button
                  className="profile-tile-btn"
                  type="button"
                  title={t("profile.about", "About DhanSetu")}
                  onClick={() => handleOpenPlatformModal({ type: "about" })}
                >
                  <span aria-hidden="true">ℹ</span>
                  <span>{t("profile.tileAbout", "About")}</span>
                </button>
                <button
                  className="profile-tile-btn"
                  type="button"
                  title={t("profile.terms", "Terms & Conditions")}
                  onClick={() => handleOpenPlatformModal({ type: "terms" })}
                >
                  <span aria-hidden="true">📜</span>
                  <span>{t("profile.tileTerms", "Terms")}</span>
                </button>
              </div>
              <div className="profile-lang-row mobile" role="group" aria-label={t("profile.language", "Language")}>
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
              <a
                className="fuse-dropdown-item"
                href={FEEDBACK_FORM_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={closeMobile}
              >
                <span className="fuse-dropdown-icon" aria-hidden="true">💬</span>
                <span className="fuse-dropdown-copy">
                  <strong>{t("profile.feedback", "Share Beta Feedback")}</strong>
                  <span>{t("profile.feedbackDesc", "Help us improve DhanSetu")}</span>
                </span>
              </a>
            </nav>
          </>,
          document.body,
        )}
      <Suspense fallback={null}>
        {lifestyleOpen && (
          <LifestyleSimulatorModal open={lifestyleOpen} onClose={() => setLifestyleOpen(false)} />
        )}
        {searchOpen && (
          <GlobalSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            onOpenModal={handleOpenPlatformModal}
          />
        )}
        {releaseOpen && (
          <ReleaseNotesModal
            open={releaseOpen}
            onClose={() => setReleaseOpen(false)}
            highlightVersion={releaseHighlight}
          />
        )}
        {infoModalKey !== null && (
          <ContentInfoModal
            open={infoModalKey !== null}
            sectionKey={infoModalKey}
            onClose={() => setInfoModalKey(null)}
          />
        )}
        {faqOpen && (
          <FaqModal
            open={faqOpen}
            onClose={() => setFaqOpen(false)}
            highlightSlug={faqHighlight}
          />
        )}
        {quickAddOpen && (
          <QuickAddModal
            open={quickAddOpen}
            onClose={() => setQuickAddOpen(false)}
            onOpenBulkImport={() => setBulkImportOpen(true)}
          />
        )}
        {bulkImportOpen && (
          <BulkImportModal
            open={bulkImportOpen}
            onClose={() => setBulkImportOpen(false)}
          />
        )}
        {plansOpen && (
          <SubscriptionsModal
            open={plansOpen}
            onClose={() => setPlansOpen(false)}
          />
        )}
      </Suspense>
    </>
  );
}
