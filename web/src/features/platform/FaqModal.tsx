import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n/I18nContext";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import { fetchFaqs, type FaqEntry } from "./api";

type Props = {
  open: boolean;
  onClose: () => void;
  highlightSlug?: string;
};

export function FaqModal({ open, onClose, highlightSlug }: Props) {
  const { language, t, trDb } = useI18n();
  const [items, setItems] = useState<FaqEntry[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [expandedSlug, setExpandedSlug] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useModalScrollLock(open, onClose);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchFaqs(language, "", ctrl.signal)
      .then((res) => {
        setItems(res.results || []);
        setCategories(["All", ...(res.categories || [])]);
        if (highlightSlug) {
          setExpandedSlug(highlightSlug);
          setSelectedCategory("All");
          setQuery("");
        } else if (res.results?.[0]) {
          setExpandedSlug(res.results[0].slug);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load FAQs.");
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open, language, highlightSlug]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== "All" && item.category !== selectedCategory) return false;
      if (!q) return true;
      const localizedQ = trDb("faq", item.slug, "question", item.question);
      const localizedA = trDb("faq", item.slug, "answer", item.answer);
      return (
        localizedQ.toLowerCase().includes(q) ||
        localizedA.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
      );
    });
  }, [items, selectedCategory, query, trDb]);

  if (!open) return null;

  return createPortal(
    <div
      className="ds-modal-backdrop ds-platform-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="faq-modal-title"
      onClick={onClose}
    >
      <div className="ds-modal ds-platform-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ds-platform-header">
          <div>
            <span className="ds-platform-eyebrow">❓ HELP CENTER</span>
            <h2 id="faq-modal-title">{t("faqs.title", "Frequently Asked Questions")}</h2>
            <p>{t("faqs.subtitle", "Searchable answers loaded live from database.")}</p>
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
          <div className="faq-controls">
            <input
              type="search"
              className="faq-search-input"
              placeholder={t("faqs.searchPlaceholder", "Search questions, security, loans, AI…")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="faq-category-chips" role="tablist" aria-label="FAQ categories">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === cat}
                  className={`ls-chip${selectedCategory === cat ? " is-active" : ""}`}
                  onClick={() => setSelectedCategory(cat)}
                >
                  {cat === "All" ? t("common.all", "All") : cat}
                </button>
              ))}
            </div>
          </div>

          {loading && <div className="ds-platform-state">{t("common.loading", "Loading…")}</div>}
          {error && <div className="inline-alert" role="alert">{error}</div>}
          {!loading && !error && filtered.length === 0 && (
            <div className="ds-platform-state">{t("search.noResults", "No matching results found")}</div>
          )}

          <div className="rn-accordion-list">
            {filtered.map((item) => {
              const isOpen = expandedSlug === item.slug;
              return (
                <article
                  key={item.id}
                  className={`rn-item${isOpen ? " is-open" : ""}${highlightSlug === item.slug ? " is-latest" : ""}`}
                >
                  <button
                    type="button"
                    className="rn-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedSlug(isOpen ? "" : item.slug)}
                  >
                    <div className="rn-trigger-main">
                      <div className="rn-version-row">
                        <span className="faq-cat-pill">
                          <span aria-hidden="true">{item.icon}</span> {item.category}
                        </span>
                      </div>
                      <strong>{trDb("faq", item.slug, "question", item.question)}</strong>
                    </div>
                    <span className="rn-chevron" aria-hidden="true">▾</span>
                  </button>
                  {isOpen && (
                    <div className="rn-panel">
                      <p className="rn-summary">{trDb("faq", item.slug, "answer", item.answer)}</p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            {filtered.length} question{filtered.length === 1 ? "" : "s"}
          </span>
          <button type="button" className="primary-button" onClick={onClose}>
            {t("common.close", "Close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
