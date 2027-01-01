import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { CustomAlertProvider } from "../components/ui/CustomAlertService";
import { ConfirmDialogProvider } from "../components/ui/ConfirmDialogService";
import { AppErrorBoundary } from "../components/ui/AppErrorBoundary";
import { MoneyLoader } from "../components/ui/MoneyLoader";
import { UpdatePrompt } from "../components/ui/UpdatePrompt";
import { ReportProvider } from "../features/complaints/ReportModal";
import { SessionProvider, useSession } from "./SessionContext";
import { ProfileProvider } from "./ProfileContext";
import { SubscriptionProvider } from "./SubscriptionContext";
import { FeatureConfigProvider, useFeatureConfig } from "./FeatureConfigContext";
import { ThemeProvider } from "./ThemeContext";
import { UnsavedChangesProvider } from "./UnsavedChangesContext";
import { I18nProvider } from "../i18n/I18nContext";
import { SeoManager } from "./SeoManager";

// Route-level code splitting: each screen downloads only when visited
const AccessPage = lazy(() =>
  import("../features/authentication/pages/AccessPage").then((m) => ({ default: m.AccessPage })),
);
const DashboardPage = lazy(() =>
  import("../pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const TransactionsPage = lazy(() =>
  import("../pages/TransactionsPage").then((m) => ({ default: m.TransactionsPage })),
);
const PersonalFinancePage = lazy(() =>
  import("../pages/PersonalFinancePage").then((m) => ({ default: m.PersonalFinancePage })),
);
const LoansPage = lazy(() =>
  import("../pages/LoansPage").then((m) => ({ default: m.LoansPage })),
);
const RecoveryPage = lazy(() =>
  import("../pages/RecoveryPage").then((m) => ({ default: m.RecoveryPage })),
);
const CommunityPage = lazy(() =>
  import("../pages/CommunityPage").then((m) => ({ default: m.CommunityPage })),
);
const MessagesPage = lazy(() =>
  import("../pages/MessagesPage").then((m) => ({ default: m.MessagesPage })),
);
const GroupsPage = lazy(() =>
  import("../pages/GroupsPage").then((m) => ({ default: m.GroupsPage })),
);
const RemindersPage = lazy(() =>
  import("../pages/RemindersPage").then((m) => ({ default: m.RemindersPage })),
);
const NotesPage = lazy(() =>
  import("../pages/NotesPage").then((m) => ({ default: m.NotesPage })),
);
const SplitPage = lazy(() =>
  import("../pages/SplitPage").then((m) => ({ default: m.SplitPage })),
);
const AgreementsPage = lazy(() =>
  import("../pages/AgreementsPage").then((m) => ({ default: m.AgreementsPage })),
);
const ReportsPage = lazy(() =>
  import("../pages/ReportsPage").then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import("../pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const BlogsPage = lazy(() =>
  import("../pages/BlogsPage").then((m) => ({ default: m.BlogsPage })),
);
const NotFoundPage = lazy(() =>
  import("../pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })),
);

const appMetadata = {
  loadingLabel: "Preparing your financial space…",
};

function FeatureGate({ featureKey, children }: { featureKey: string; children: ReactNode }) {
  const { isEnabled, getLabel } = useFeatureConfig();
  if (!isEnabled(featureKey)) {
    return (
      <section className="panel" style={{ maxWidth: 640, margin: "40px auto", textAlign: "center", padding: "32px 24px" }}>
        <p className="eyebrow">FEATURE UNAVAILABLE</p>
        <h1 style={{ marginTop: 8 }}>{getLabel(featureKey, "This feature")} is currently turned off</h1>
        <p className="welcome-copy" style={{ marginTop: 10 }}>
          An administrator has temporarily disabled this module in the feature configuration. Please check back later.
        </p>
      </section>
    );
  }
  return <>{children}</>;
}

function ProtectedApp() {
  const { user, loading } = useSession();
  const location = useLocation();

  if (loading) {
    return <MoneyLoader label={appMetadata.loadingLabel} variant="screen" />;
  }
  if (!user) {
    const fullTarget = `${location.pathname}${location.search}`;
    if (location.search.includes("join=")) {
      try {
        window.sessionStorage.setItem("finubria-post-login-redirect", fullTarget);
      } catch {
        // ignore storage errors
      }
    }
    return <Navigate to="/login" replace state={{ from: fullTarget }} />;
  }
  return (
    <UnsavedChangesProvider>
      <AppShell>
        <div key={location.pathname} className="ds-page-enter">
          <AppErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<MoneyLoader label="Loading page…" />}>
              <Outlet />
            </Suspense>
          </AppErrorBoundary>
        </div>
      </AppShell>
    </UnsavedChangesProvider>
  );
}

function App() {
  useEffect(() => {
    const markPointerInput = () => {
      document.documentElement.dataset.inputMode = "pointer";
    };
    const markKeyboardInput = (event: KeyboardEvent) => {
      if (["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        document.documentElement.dataset.inputMode = "keyboard";
      }
    };

    document.addEventListener("pointerdown", markPointerInput);
    document.addEventListener("keydown", markKeyboardInput);
    return () => {
      document.removeEventListener("pointerdown", markPointerInput);
      document.removeEventListener("keydown", markKeyboardInput);
      delete document.documentElement.dataset.inputMode;
    };
  }, []);

  return (
    <BrowserRouter>
      <SeoManager />
      <SessionProvider>
        <ProfileProvider>
        <SubscriptionProvider>
        <I18nProvider>
          <FeatureConfigProvider>
            <ThemeProvider>
              <CustomAlertProvider>
                <ConfirmDialogProvider>
                  <ReportProvider>
                    <Routes>
                      <Route
                        path="/login"
                        element={
                          <Suspense fallback={<MoneyLoader label={appMetadata.loadingLabel} variant="screen" />}>
                            <AccessPage mode="login" />
                          </Suspense>
                        }
                      />
                      <Route
                        path="/register"
                        element={
                          <Suspense fallback={<MoneyLoader label={appMetadata.loadingLabel} variant="screen" />}>
                            <AccessPage mode="register" />
                          </Suspense>
                        }
                      />
                      <Route element={<ProtectedApp />}>
                        <Route path="/" element={<Navigate to="/overview" replace />} />
                        <Route path="/overview" element={<FeatureGate featureKey="overview"><DashboardPage /></FeatureGate>} />
                        <Route path="/dashboard" element={<Navigate to="/overview" replace />} />
                        <Route path="/transactions" element={<FeatureGate featureKey="transactions"><TransactionsPage /></FeatureGate>} />
                        <Route path="/finance" element={<FeatureGate featureKey="finance"><PersonalFinancePage /></FeatureGate>} />
                        <Route path="/loans" element={<FeatureGate featureKey="loans"><LoansPage /></FeatureGate>} />
                        <Route path="/recovery" element={<FeatureGate featureKey="recovery"><RecoveryPage /></FeatureGate>} />
                        <Route path="/community" element={<FeatureGate featureKey="community"><CommunityPage /></FeatureGate>} />
                        <Route path="/messages" element={<FeatureGate featureKey="messages"><MessagesPage /></FeatureGate>} />
                        <Route path="/groups" element={<FeatureGate featureKey="groups"><GroupsPage /></FeatureGate>} />
                        <Route path="/reminders" element={<FeatureGate featureKey="reminders"><RemindersPage /></FeatureGate>} />
                        <Route path="/notes" element={<FeatureGate featureKey="notes"><NotesPage /></FeatureGate>} />
                        <Route path="/split" element={<SplitPage />} />
                        <Route path="/agreements" element={<AgreementsPage />} />
                        <Route path="/reports" element={<FeatureGate featureKey="reports"><ReportsPage /></FeatureGate>} />
                        <Route path="/blogs" element={<BlogsPage />} />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="*" element={<NotFoundPage />} />
                      </Route>
                    </Routes>
                    <UpdatePrompt />
                  </ReportProvider>
                </ConfirmDialogProvider>
              </CustomAlertProvider>
            </ThemeProvider>
          </FeatureConfigProvider>
        </I18nProvider>
        </SubscriptionProvider>
        </ProfileProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}

export default App;
