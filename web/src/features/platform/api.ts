import { apiRequest } from "../../shared/api";

export type ReleaseChange = {
  type: "new" | "improved" | "fixed" | "security" | string;
  text: string;
};

export type ReleaseNoteItem = {
  id: string;
  version: string;
  title: string;
  summary: string;
  changes: ReleaseChange[];
  released_at: string;
  is_latest: boolean;
};

export type AppInfoSectionBlock = {
  heading: string;
  body: string;
  highlight?: boolean;
};

export type AppInfoResponse = {
  section_key: string;
  version: string;
  title: string;
  subtitle: string;
  sections: AppInfoSectionBlock[];
  metadata: Record<string, unknown>;
  effective_date: string | null;
  updated_at: string;
  accepted_by_user: boolean;
  accepted_version: string;
  accepted_at: string | null;
};

export type FaqEntry = {
  id: string;
  slug: string;
  category: string;
  question: string;
  answer: string;
  icon: string;
  keywords: string;
};

export type GlobalSearchResult = {
  id: string;
  category: string;
  icon: string;
  title: string;
  snippet: string;
  action_type: "route" | "modal" | "action";
  target: string;
  highlight?: string;
};

export function fetchReleaseNotes(lang: string, signal?: AbortSignal) {
  return apiRequest<{ results: ReleaseNoteItem[]; latest_version: string | null }>(
    `/content/release-notes/?lang=${encodeURIComponent(lang)}`,
    { signal },
  );
}

export function fetchInfoSection(
  sectionKey: "about" | "terms",
  lang: string,
  signal?: AbortSignal,
) {
  return apiRequest<AppInfoResponse>(
    `/content/pages/${encodeURIComponent(sectionKey)}/?lang=${encodeURIComponent(lang)}`,
    { signal },
  );
}

export function acceptTerms(csrfToken: string) {
  return apiRequest<{
    accepted: boolean;
    version: string;
    accepted_at: string;
    detail: string;
  }>("/content/pages/terms/accept/", { method: "POST", csrfToken });
}

export function fetchFaqs(lang: string, category = "", signal?: AbortSignal) {
  const params = new URLSearchParams({ lang });
  if (category && category !== "All") params.set("category", category);
  return apiRequest<{ results: FaqEntry[]; categories: string[] }>(
    `/content/faqs/?${params.toString()}`,
    { signal },
  );
}

export function searchGlobal(query: string, lang: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ q: query, lang });
  return apiRequest<{ results: GlobalSearchResult[]; query: string }>(
    `/content/search/?${params.toString()}`,
    { signal },
  );
}

/** Navigates smoothly and briefly pulses any element matching [data-search-target="..."]. */
export function pulseSearchTarget(targetId: string, retries = 10) {
  if (!targetId) return;
  let attempts = 0;
  const tryPulse = () => {
    const el = document.querySelector<HTMLElement>(`[data-search-target="${targetId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("ds-search-highlight");
      // Force reflow so repeat searches re-trigger the pulse
      void el.offsetWidth;
      el.classList.add("ds-search-highlight");
      window.setTimeout(() => el.classList.remove("ds-search-highlight"), 3200);
      return;
    }
    attempts += 1;
    if (attempts < retries) {
      window.setTimeout(tryPulse, 140);
    }
  };
  window.setTimeout(tryPulse, 120);
}
