import { Suspense, lazy, useState, type ReactNode } from "react";
import { useFeatureConfig } from "../../app/FeatureConfigContext";
import { useI18n } from "../../i18n/I18nContext";
import { ProfileCompletionBanner } from "../ui/ProfileCompletionBanner";
import { HeaderNav } from "./HeaderNav";

const FeedbackModal = lazy(() =>
  import("../../features/complaints/FeedbackModal").then((m) => ({
    default: m.FeedbackModal,
  })),
);

const FloatingAiAssistant = lazy(() =>
  import("../../features/assistant/FloatingAiAssistant").then((m) => ({
    default: m.FloatingAiAssistant,
  })),
);
const FloatingCalculator = lazy(() =>
  import("../ui/FloatingCalculator").then((m) => ({
    default: m.FloatingCalculator,
  })),
);

export function AppShell({ children }: { children: ReactNode }) {
  const { getMeta, isEnabled } = useFeatureConfig();
  const { t } = useI18n();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const brand = getMeta("brand");
  const brandName = t("brand.name", String(brand.display_name || "Finubria"));
  const tagline = t("brand.tagline", String(brand.tagline || "Your money. Your trust. Your control."));
  const copyright = String(brand.copyright || "© 2027 Yukti Genesis. All rights reserved.");

  const companyUrl = String(brand.company_url || "https://yuktigenesis.com/");
  const companyName = "Yukti Genesis";
  const copyrightParts = copyright.split(companyName);

  return (
    <div className="app-shell fuse-shell">
      <HeaderNav />
      <main className="main-content">
        <div className="page-content">
          <ProfileCompletionBanner />
          {children}
        </div>
        <footer className="app-footer">
          <div className="app-footer-content">
            <span>
              {brandName} <span aria-hidden="true">·</span> {tagline}{" "}
              <span aria-hidden="true">·</span>{" "}
              <button
                type="button"
                className="footer-company-link footer-feedback-btn"
                onClick={() => setFeedbackOpen(true)}
              >
                {t("footer.feedback", "Send feedback")}
              </button>
            </span>
            <span>
              {copyrightParts.length > 1 ? (
                <>
                  {copyrightParts[0]}
                  <a
                    className="footer-company-link"
                    href={companyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {companyName}
                  </a>{" "}
                  {t("footer.rights", "All rights reserved.")}
                </>
              ) : (
                copyright
              )}
            </span>
          </div>
        </footer>
      </main>
      <Suspense fallback={null}>
        <FloatingCalculator />
        {isEnabled("ai_assistant") && <FloatingAiAssistant />}
        {feedbackOpen && (
          <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
        )}
      </Suspense>
    </div>
  );
}
