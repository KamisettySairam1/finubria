import { useEffect } from "react";
import { useLocation } from "react-router-dom";

type RouteSeo = {
  title: string;
  description: string;
  robots: string;
  canonicalPath: string;
};

const SITE_URL = "https://finubria.amplify.app";

const DEFAULT_SEO: RouteSeo = {
  title: "Finubria | Personal Finance, Smart Loans & Recovery",
  description:
    "Track monthly cash flow vs. net worth, model floating-rate bank loans, protect financial records with encryption, and decide smarter with live AI.",
  robots: "noindex, nofollow",
  canonicalPath: "/",
};

const ROUTE_SEO: Record<string, RouteSeo> = {
  "/": {
    title: "Finubria | Your Money. Your Trust. Your Control.",
    description:
      "Finubria makes personal finance simple, transparent, and secure with cash-flow clarity, smart loans, reminders, and AI.",
    robots: "index, follow",
    canonicalPath: "/",
  },
  "/login": {
    title: "Sign In | Finubria — Personal Finance & Smart Loans",
    description:
      "Sign in securely to Finubria using password or Google Sign-In to manage your personal finance, loans, and reminders.",
    robots: "index, follow",
    canonicalPath: "/login",
  },
  "/register": {
    title: "Create Account | Finubria — Free Personal Finance Beta",
    description:
      "Join Finubria for free to track cash flow, floating-rate loans, encrypted receipts, reminders, and multi-language finance insights.",
    robots: "index, follow",
    canonicalPath: "/register",
  },
  "/overview": {
    title: "Overview | Finubria",
    description: "Monthly & yearly cash flow clearly separated from all-time net worth.",
    robots: "noindex, nofollow",
    canonicalPath: "/overview",
  },
  "/transactions": {
    title: "Transactions | Finubria",
    description: "Track income, expenses, receipts, approvals, and CSV/PDF exports.",
    robots: "noindex, nofollow",
    canonicalPath: "/transactions",
  },
  "/finance": {
    title: "Personal Finance | Finubria",
    description: "Manage budgets, investments, savings, goals, and exports.",
    robots: "noindex, nofollow",
    canonicalPath: "/finance",
  },
  "/loans": {
    title: "Loans & Shock Test | Finubria",
    description: "Track borrowed bank loans, lent receivables, and floating-rate EMI impact.",
    robots: "noindex, nofollow",
    canonicalPath: "/loans",
  },
  "/recovery": {
    title: "Recovery | Finubria",
    description: "Structured lending recovery workflows and agent agreements.",
    robots: "noindex, nofollow",
    canonicalPath: "/recovery",
  },
  "/community": {
    title: "Community | Finubria",
    description: "Connect with verified Finubria members on finance and lending topics.",
    robots: "noindex, nofollow",
    canonicalPath: "/community",
  },
  "/messages": {
    title: "Messages | Finubria",
    description: "Encrypted peer-to-peer messages inside Finubria.",
    robots: "noindex, nofollow",
    canonicalPath: "/messages",
  },
  "/groups": {
    title: "Groups | Finubria",
    description: "Shared finance groups and coordinated tracking.",
    robots: "noindex, nofollow",
    canonicalPath: "/groups",
  },
  "/reminders": {
    title: "Reminders | Finubria",
    description: "Email and WhatsApp payment reminders for yourself or others.",
    robots: "noindex, nofollow",
    canonicalPath: "/reminders",
  },
  "/notes": {
    title: "Notes | Finubria",
    description: "Private mobile-style finance and everyday notes with unlimited text.",
    robots: "noindex, nofollow",
    canonicalPath: "/notes",
  },
  "/split": {
    title: "Split Bills & Expenses | Finubria",
    description: "Splitwise-style shared expense tracking, debt simplification, and settlements.",
    robots: "noindex, nofollow",
    canonicalPath: "/split",
  },
  "/agreements": {
    title: "Mutual Agreements | Finubria",
    description: "Dual-approval records for physical cash and virtual transactions.",
    robots: "noindex, nofollow",
    canonicalPath: "/agreements",
  },
  "/reports": {
    title: "Reports | Finubria",
    description: "Downloadable financial insights, trends, CSV and PDF statements.",
    robots: "noindex, nofollow",
    canonicalPath: "/reports",
  },
  "/settings": {
    title: "Account Preferences | Finubria",
    description: "Profile, KYC verification, security, language, currency, and theme.",
    robots: "noindex, nofollow",
    canonicalPath: "/settings",
  },
  "/blogs": {
    title: "Finance Pulse Blogs | Finubria Pro Insights",
    description: "Daily inflation, GST, tax & RBI policy updates explained with plain wallet impact.",
    robots: "noindex, nofollow",
    canonicalPath: "/blogs",
  },
};

function setMetaTag(selector: string, attr: "name" | "property", key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function setCanonical(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

export function SeoManager() {
  const { pathname } = useLocation();

  useEffect(() => {
    const seo = ROUTE_SEO[pathname] ?? DEFAULT_SEO;
    const url = `${SITE_URL}${seo.canonicalPath}`;
    document.title = seo.title;
    setMetaTag('meta[name="description"]', "name", "description", seo.description);
    setMetaTag('meta[name="robots"]', "name", "robots", seo.robots);
    setMetaTag('meta[property="og:title"]', "property", "og:title", seo.title);
    setMetaTag('meta[property="og:description"]', "property", "og:description", seo.description);
    setMetaTag('meta[property="og:url"]', "property", "og:url", url);
    setCanonical(url);
  }, [pathname]);

  return null;
}
