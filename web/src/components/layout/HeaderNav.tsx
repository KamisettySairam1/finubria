import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subscribeGlobalSync } from "../../shared/swrCache";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import SvgIcon from "@mui/material/SvgIcon";
import { useFeatureConfig } from "../../app/FeatureConfigContext";
import { useSession } from "../../app/SessionContext";
import { useSubscription } from "../../app/SubscriptionContext";
import { useTheme } from "../../app/ThemeContext";
import { LANGUAGE_OPTIONS, useI18n } from "../../i18n/I18nContext";
import { useConfirmDialog } from "../ui/ConfirmDialogService";
import { useModalScrollLock } from "../ui/useModalScrollLock";
import { AppTooltip } from "../ui/Tooltip";
import { useReport } from "../../features/complaints/ReportModal";
import { NotificationsMenu } from "../../features/notifications/NotificationsMenu";
import type { PlatformModalRequest } from "../../features/platform/GlobalSearchModal";
import { MobileBottomNav } from "./MobileBottomNav";
import { MobileMoreSheet } from "./MobileMoreSheet";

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
const FeedbackModal = lazy(() =>
  import("../../features/complaints/FeedbackModal").then((m) => ({ default: m.FeedbackModal })),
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

export function HeaderNav() {
  const { user, logout } = useSession();
  const { currentPlanName: planName } = useSubscription();
  const { features, isEnabled, getMeta, getLabel } = useFeatureConfig();
  const { theme, toggleTheme } = useTheme();
  const [syncCount, setSyncCount] = useState(0);
  useEffect(() => subscribeGlobalSync(setSyncCount), []);
  const isSyncing = syncCount > 0;
  const { language, setLanguage, t } = useI18n();
  const { confirm } = useConfirmDialog();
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
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  // Idle-prefetch SubscriptionsModal chunk so opening the plans popup is instantaneous
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void import("../../features/subscriptions/SubscriptionsModal");
    }, 1200);
    return () => window.clearTimeout(timer);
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
  const brandName = t("brand.name", String(brandMeta.display_name || "Finubria"));
  const overviewMeta = getMeta("overview");
  const overviewLabel = t("nav.overview", getLabel("overview", "Overview"));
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
        label: t(`nav.item.${entry.feature_key}`, String(entry.config.display_name || entry.feature_key)),
        to: String(entry.config.route),
        icon: String(entry.config.icon || "•"),
        description: t(`nav.item.${entry.feature_key}Desc`, String(entry.config.description || "")),
      };
      if (existing) {
        existing.items.push(navItem);
      } else {
        groups.set(groupId, {
          id: groupId,
          label: t(
            `nav.${groupId}`,
            String(entry.config.module_label || DEFAULT_MODULE_LABELS[groupId] || groupId),
          ),
          icon: String(entry.config.module_icon || DEFAULT_MODULE_ICONS[groupId] || "•"),
          order: MODULE_ORDER.indexOf(groupId),
          items: [navItem],
        });
      }
    }

    // Always expose Split & Mutual Agreements inside Tools / Lending navigation
    const ensureItem = (groupId: string, entry: NavEntry) => {
      const grp = groups.get(groupId);
      if (!grp) return;
      if (!grp.items.some((it) => it.to === entry.to)) {
        grp.items.push(entry);
      }
    };
    ensureItem("tools", {
      key: "split",
      label: "Split",
      to: "/split",
      icon: "⇄",
      description: "Split shared bills & settle up",
    });
    ensureItem("lending", {
      key: "agreements",
      label: "Mutual Agreements",
      to: "/agreements",
      icon: "🤝",
      description: "Dual-approval cash & online records",
    });

    return Array.from(groups.values()).sort((a, b) => a.order - b.order);
  }, [features, t]);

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
    setOpenMenu(null);
    setMobileOpen(false);
    const ok = await confirm({
      title: t("profile.signOut", "Sign out"),
      message: "Are you sure you want to sign out of this device?",
      confirmLabel: t("profile.signOut", "Sign out"),
      cancelLabel: t("common.cancel", "Cancel"),
    });
    if (!ok) return;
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
          <img className="brand-mark brand-logo-img" src="/finubria-logo.svg" alt="" width={32} height={32} />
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
        <AppTooltip content="Quick Add (Alt+N)" delayMs={450}>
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
            <span className="header-quick-add-label">{t("nav.add", "Add")}</span>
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

        <AppTooltip content={isSyncing ? "Syncing latest data…" : "Up to date · Tap to refresh"} delayMs={350}>
          <button
            className={`header-icon-btn header-sync-btn${isSyncing ? " is-syncing" : ""}`}
            type="button"
            aria-label={isSyncing ? "Syncing latest data" : "Refresh data"}
            aria-busy={isSyncing}
            onClick={() => window.dispatchEvent(new CustomEvent("app:sync-tick"))}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
          </button>
        </AppTooltip>

        <button
          className="header-icon-btn header-theme-btn"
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
                      {t("profile.subscriptions", "Subscription & Plans")} <span className="menu-plan-pill">{planName}</span>
                    </strong>
                    <span>{t("profile.subscriptionsDesc", "Free, Plus & Pro limits")}</span>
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
                      {t("profile.blogs", "Finance Pulse Blogs")} <span className="menu-plan-pill is-pro">Pro</span>
                    </strong>
                    <span>{t("profile.blogsDesc", "Inflation, GST, tax & RBI alerts")}</span>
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
                  title={t("profile.about", "About Finubria")}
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
                <button
                  className="profile-foot-chip"
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    setFeedbackOpen(true);
                  }}
                >
                  <span aria-hidden="true">💬</span> {t("profile.feedback", "Feedback")}
                </button>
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
                    <span aria-hidden="true">⚑</span> {t("profile.report", "Report")}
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

      <MobileBottomNav
        moreOpen={mobileOpen}
        onToggleMore={() => setMobileOpen((curr) => !curr)}
        onOpenQuickAdd={() => {
          setOpenMenu(null);
          setMobileOpen(false);
          setQuickAddOpen(true);
        }}
      />

      <MobileMoreSheet
        open={mobileOpen}
        onClose={closeMobile}
        moduleGroups={moduleGroups}
        planName={planName}
        settingsRoute={String(settingsMeta.route || "/settings")}
        complaintsEnabled={complaintsEnabled}
        aiEnabled={isEnabled("ai_assistant")}
        onOpenFeedback={() => setFeedbackOpen(true)}
        onOpenModal={handleOpenPlatformModal}
        onOpenBulkImport={() => setBulkImportOpen(true)}
        onOpenReport={() => openReport({ targetType: "header" })}
        onSignOut={() => void handleSignOut()}
      />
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
        {feedbackOpen && (
          <FeedbackModal
            open={feedbackOpen}
            onClose={() => setFeedbackOpen(false)}
          />
        )}
      </Suspense>
    </>
  );
}
