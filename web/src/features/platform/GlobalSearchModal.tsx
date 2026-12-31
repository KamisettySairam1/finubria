import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../i18n/I18nContext";
import { useTheme } from "../../app/ThemeContext";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import { pulseSearchTarget, searchGlobal, type GlobalSearchResult } from "./api";

export type PlatformModalRequest =
  | { type: "release_notes"; highlight?: string }
  | { type: "about" }
  | { type: "terms" }
  | { type: "faqs"; highlight?: string }
  | { type: "lifestyle" }
  | { type: "plans" };

type Props = {
  open: boolean;
  onClose: () => void;
  onOpenModal: (req: PlatformModalRequest) => void;
};

type LocalShortcut = GlobalSearchResult & {
  keywords: string;
  targetHighlight?: string;
  run?: () => void;
};

export function GlobalSearchModal({ open, onClose, onOpenModal }: Props) {
  const { language, t } = useI18n();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState<GlobalSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useModalScrollLock(open, onClose);

  // Instant Airtel-style client actions + highlights
  const localActions = useMemo<LocalShortcut[]>(
    () => [
      {
        id: "act-sign-out",
        category: "Quick Actions",
        icon: "↪",
        title: t("profile.signOut", "Sign out"),
        snippet: "Jump to Account Preferences and highlight Sign out",
        action_type: "route",
        target: "/settings",
        targetHighlight: "sign-out",
        keywords: "logout signout sign out exit leave account end session",
      },
      {
        id: "act-delete-account",
        category: "Quick Actions",
        icon: "🗑",
        title: t("settings.deleteAccount", "Delete account"),
        snippet: "Disable account safely (auto-recovers on next sign-in)",
        action_type: "route",
        target: "/settings",
        targetHighlight: "delete-account",
        keywords: "delete disable deactivate remove close account recover",
      },
      {
        id: "act-plans",
        category: "App Info",
        icon: "💎",
        title: "Subscription & Plans (Plus)",
        snippet: "Compare Free, Plus & Pro features and limits",
        action_type: "modal",
        target: "plans",
        keywords: "plan plans subscription pricing billing plus pro free upgrade razorpay payment",
      },
      {
        id: "act-blogs",
        category: "Pages & Modules",
        icon: "📰",
        title: "Finance Pulse Blogs (Pro)",
        snippet: "Daily inflation, GST, tax & RBI news with wallet impact",
        action_type: "route",
        target: "/blogs",
        keywords: "blog blogs news inflation food gst tax rbi repo rate updates policy",
      },
      {
        id: "act-notes",
        category: "Pages & Modules",
        icon: "📝",
        title: t("notes.title", "Notes"),
        snippet: "Private mobile-style notes (Free 10 · Plus 50 · Pro Unlimited)",
        action_type: "route",
        target: "/notes",
        keywords: "note notes memo scratchpad write text list checklist finance",
      },
      {
        id: "act-about",
        category: "App Info",
        icon: "ℹ",
        title: t("profile.about", "About Finubria"),
        snippet: "Who we are, mission & Yukti Genesis partnership",
        action_type: "modal",
        target: "about",
        keywords: "about us me company yukti genesis partner version mission",
      },
      {
        id: "act-terms",
        category: "App Info",
        icon: "📜",
        title: t("profile.terms", "Terms & Conditions"),
        snippet: "Rules, security measures & user responsibility",
        action_type: "modal",
        target: "terms",
        keywords: "terms conditions legal policy privacy risk rules accept",
      },
      {
        id: "act-release-notes",
        category: "Release Notes",
        icon: "🚀",
        title: t("profile.releaseNotes", "Release Notes"),
        snippet: "Version history and latest updates from DB",
        action_type: "modal",
        target: "release_notes",
        keywords: "release notes updates changelog version whats new",
      },
      {
        id: "act-faqs",
        category: "FAQs",
        icon: "❓",
        title: t("profile.faqs", "FAQs & Help"),
        snippet: "Browse searchable answers from the knowledge base",
        action_type: "modal",
        target: "faqs",
        keywords: "faq help question answer support guide",
      },
      {
        id: "act-language",
        category: "Quick Actions",
        icon: "🌐",
        title: t("settings.language", "App language"),
        snippet: "Switch between English, Hindi & Telugu",
        action_type: "route",
        target: "/settings",
        targetHighlight: "language",
        keywords: "language translate i18n hindi telugu english",
      },
      {
        id: "act-currency",
        category: "Quick Actions",
        icon: "💱",
        title: t("settings.currency", "Preferred currency & timezone"),
        snippet: "Jump to currency and timezone selector",
        action_type: "route",
        target: "/settings",
        targetHighlight: "currency",
        keywords: "currency inr usd eur gbp timezone region locale",
      },
      {
        id: "act-password",
        category: "Security",
        icon: "🔑",
        title: t("settings.changePassword", "Change / Set password"),
        snippet: "Open password settings directly",
        action_type: "route",
        target: "/settings",
        targetHighlight: "password",
        keywords: "password security change reset set login",
      },
      {
        id: "act-kyc",
        category: "Security",
        icon: "🪪",
        title: "KYC Verification (Aadhaar, PAN, Photo)",
        snippet: "Complete identity and address proof",
        action_type: "route",
        target: "/settings",
        targetHighlight: "kyc",
        keywords: "kyc aadhaar pan photo selfie verification address pin",
      },
      {
        id: "act-theme",
        category: "Quick Actions",
        icon: theme === "dark" ? "☀" : "🌙",
        title: theme === "dark" ? "Switch to Light mode" : "Switch to Dark mode",
        snippet: "Toggle workspace theme immediately",
        action_type: "action",
        target: "theme",
        keywords: "theme dark light mode night appearance color",
        run: () => setTheme(theme === "dark" ? "light" : "dark"),
      },
      {
        id: "act-lifestyle",
        category: "Tools",
        icon: "🧮",
        title: t("nav.lifestyleCheck", "Lifestyle Spend Check"),
        snippet: t("nav.lifestyleDesc", "Test if a spend is safe before you buy"),
        action_type: "modal",
        target: "lifestyle",
        keywords: "lifestyle spend check simulator buy afford budget calculator",
      },
      {
        id: "act-overview",
        category: "Pages & Modules",
        icon: "⌂",
        title: t("nav.overview", "Overview"),
        snippet: "Monthly / Yearly cash flow & Net Worth snapshot",
        action_type: "route",
        target: "/overview",
        keywords: "overview dashboard home net worth income expenses",
      },
      {
        id: "act-transactions",
        category: "Pages & Modules",
        icon: "₹",
        title: "Transactions",
        snippet: "Recorded income, expenses, receipts & exports",
        action_type: "route",
        target: "/transactions",
        keywords: "transactions expenses income receipt csv pdf",
      },
      {
        id: "act-loans",
        category: "Pages & Modules",
        icon: "▤",
        title: "Loans",
        snippet: "Borrowed bank loans, lent money & floating interest",
        action_type: "route",
        target: "/loans",
        keywords: "loans borrowed lent bank home car emi floating interest",
      },
      {
        id: "act-reminders",
        category: "Pages & Modules",
        icon: "◷",
        title: "Reminders",
        snippet: "Email & WhatsApp due reminders for self or others",
        action_type: "route",
        target: "/reminders",
        keywords: "reminders due overdue email whatsapp alert",
      },
    ],
    [t, theme, setTheme],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      setRemoteResults([]);
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  // Debounced live DB search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchGlobal(trimmed, language, ctrl.signal)
        .then((res) => setRemoteResults(res.results || []))
        .catch(() => setRemoteResults([]))
        .finally(() => setLoading(false));
    }, 180);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, language, open]);

  const combinedResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedLocal = q
      ? localActions.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.snippet.toLowerCase().includes(q) ||
            item.keywords.toLowerCase().includes(q) ||
            item.category.toLowerCase().includes(q),
        )
      : localActions.slice(0, 8);

    const seen = new Set<string>();
    const merged: Array<GlobalSearchResult & { targetHighlight?: string; run?: () => void }> = [];
    for (const item of [...matchedLocal, ...remoteResults]) {
      const dedupeKey = `${item.action_type}:${item.target}:${item.title.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      merged.push(item);
    }
    return merged;
  }, [query, localActions, remoteResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function activateResult(item: GlobalSearchResult & { targetHighlight?: string; run?: () => void }) {
    onClose();
    if (item.action_type === "action" && item.run) {
      item.run();
      return;
    }
    if (item.action_type === "modal") {
      if (item.target === "release_notes") onOpenModal({ type: "release_notes", highlight: item.highlight });
      else if (item.target === "about") onOpenModal({ type: "about" });
      else if (item.target === "terms") onOpenModal({ type: "terms" });
      else if (item.target === "faqs") onOpenModal({ type: "faqs", highlight: item.highlight });
      else if (item.target === "lifestyle") onOpenModal({ type: "lifestyle" });
      else if (item.target === "plans") onOpenModal({ type: "plans" });
      return;
    }
    navigate(item.target);
    if (item.targetHighlight) {
      pulseSearchTarget(item.targetHighlight);
    }
  }

  // Group results by category while keeping flat index for keyboard nav
  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ item: (typeof combinedResults)[number]; index: number }>>();
    combinedResults.forEach((item, index) => {
      const list = map.get(item.category) || [];
      list.push({ item, index });
      map.set(item.category, list);
    });
    return Array.from(map.entries());
  }, [combinedResults]);

  if (!open) return null;

  return createPortal(
    <div
      className="ds-modal-backdrop gs-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("search.title", "Global Search")}
      onClick={onClose}
    >
      <div className="gs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="gs-input-row">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            className="gs-input"
            placeholder={t("nav.searchPlaceholder", "Search features, FAQs, transactions, actions…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) => Math.min(i + 1, Math.max(0, combinedResults.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter" && combinedResults[activeIndex]) {
                e.preventDefault();
                activateResult(combinedResults[activeIndex]);
              }
            }}
          />
          <button type="button" className="gs-esc-pill" onClick={onClose}>
            Esc
          </button>
        </div>

        <div className="gs-results">
          {!query.trim() && (
            <div className="gs-hint-bar">{t("search.hint", "Try: logout, about, terms, FAQ, dark mode, calculator, loan")}</div>
          )}

          {loading && <div className="gs-state">Searching Finubria…</div>}

          {!loading && combinedResults.length === 0 && (
            <div className="gs-state">{t("search.noResults", "No matching results found")}</div>
          )}

          {grouped.map(([category, rows]) => (
            <div key={category} className="gs-group">
              <div className="gs-group-label">{category}</div>
              {rows.map(({ item, index }) => (
                <button
                  key={item.id}
                  type="button"
                  className={`gs-item${index === activeIndex ? " is-active" : ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => activateResult(item)}
                >
                  <span className="gs-item-icon" aria-hidden="true">{item.icon}</span>
                  <span className="gs-item-copy">
                    <strong>{item.title}</strong>
                    <span>{item.snippet}</span>
                  </span>
                  <span className="gs-item-arrow" aria-hidden="true">↵</span>
                </button>
              ))}
            </div>
          ))}
        </div>

        <div className="gs-footer">
          <span>{t("search.footerTip", "Navigate with ↑↓ · Enter to open · Esc to close")}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
