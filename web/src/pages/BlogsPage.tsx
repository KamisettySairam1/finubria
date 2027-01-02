import { Suspense, lazy, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../app/SessionContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { useModalScrollLock } from "../components/ui/useModalScrollLock";
import { PageStatus } from "../components/ui/PageStatus";
import { getSwr, setSwr } from "../shared/swrCache";
import {
  getBlogDetail,
  listBlogs,
  publishBlog,
  type BlogDetail,
  type BlogSummary,
} from "../features/blogs/api";

const SubscriptionsModal = lazy(() =>
  import("../features/subscriptions/SubscriptionsModal").then((m) => ({
    default: m.SubscriptionsModal,
  })),
);

const IMPACT_LABELS: Record<string, string> = {
  high: "High Impact",
  medium: "Moderate Impact",
  info: "Good to Know",
};

export function BlogsPage() {
  const { csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const initialCache = getSwr<{
    results: BlogSummary[];
    categories: string[];
    has_pro_access: boolean;
    is_admin: boolean;
  }>("blogs:All");
  const [blogs, setBlogs] = useState<BlogSummary[]>(() => initialCache?.results ?? []);
  const [categories, setCategories] = useState<string[]>(
    () => (initialCache?.categories ? ["All", ...initialCache.categories] : ["All"]),
  );
  const [activeCategory, setActiveCategory] = useState("All");
  const [hasPro, setHasPro] = useState(() => Boolean(initialCache?.has_pro_access));
  const [isAdmin, setIsAdmin] = useState(() => Boolean(initialCache?.is_admin));
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState<string | null>(null);

  const [selectedBlog, setSelectedBlog] = useState<BlogDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);

  // Admin publisher drawer
  const [showPublish, setShowPublish] = useState(false);
  const [pubTitle, setPubTitle] = useState("");
  const [pubCategory, setPubCategory] = useState("Inflation");
  const [pubImpact, setPubImpact] = useState<"high" | "medium" | "info">("high");
  const [pubTeaser, setPubTeaser] = useState("");
  const [pubBody, setPubBody] = useState("");
  const [pubWallet, setPubWallet] = useState("");
  const [pubTips, setPubTips] = useState("");
  const [pubDate, setPubDate] = useState("");
  const [publishing, setPublishing] = useState(false);

  useModalScrollLock(selectedBlog !== null, () => setSelectedBlog(null));
  useModalScrollLock(showPublish, () => setShowPublish(false));

  async function load(cat = activeCategory, signal?: AbortSignal) {
    const key = `blogs:${cat}`;
    const cached = getSwr<{
      results: BlogSummary[];
      categories: string[];
      has_pro_access: boolean;
      is_admin: boolean;
    }>(key);
    if (cached) {
      setBlogs(cached.results || []);
      setCategories(["All", ...(cached.categories || [])]);
      setHasPro(Boolean(cached.has_pro_access));
      setIsAdmin(Boolean(cached.is_admin));
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await listBlogs(cat, signal);
      setBlogs(res.results || []);
      setCategories(["All", ...(res.categories || [])]);
      setHasPro(Boolean(res.has_pro_access));
      setIsAdmin(Boolean(res.is_admin));
      setSwr(key, {
        results: res.results || [],
        categories: res.categories || [],
        has_pro_access: Boolean(res.has_pro_access),
        is_admin: Boolean(res.is_admin),
      });
    } catch (err) {
      if (!signal?.aborted && !cached) {
        setError(err instanceof Error ? err.message : "Could not load Finance Pulse blogs.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const ctrl = new AbortController();
    void load(activeCategory, ctrl.signal);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory]);

  async function openArticle(summary: BlogSummary) {
    setDetailLoading(true);
    try {
      const detail = await getBlogDetail(summary.slug);
      setSelectedBlog(detail);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not open article.", "error");
    } finally {
      setDetailLoading(false);
    }
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    setPublishing(true);
    try {
      await publishBlog(
        {
          title: pubTitle.trim(),
          category: pubCategory.trim() || "Inflation",
          impact_level: pubImpact,
          teaser: pubTeaser.trim(),
          body: pubBody.trim(),
          wallet_impact: pubWallet
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          action_tips: pubTips
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          effective_date: pubDate || null,
          is_pro_only: true,
        },
        csrfToken,
      );
      showAlert("Blog published to Finance Pulse!", "success");
      setShowPublish(false);
      setPubTitle("");
      setPubTeaser("");
      setPubBody("");
      setPubWallet("");
      setPubTips("");
      setPubDate("");
      void load(activeCategory);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not publish blog.", "error");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">FINANCE PULSE · PRO INSIGHTS</p>
          <h1>Finance News &amp; Impact Blogs</h1>
          <p className="welcome-copy">
            Stay ahead of food inflation, GST updates, RBI rate shifts, and tax changes — explained in plain
            language showing exactly how they hit your wallet.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {!hasPro && (
            <button
              className="primary-button page-action"
              type="button"
              onClick={() => setPlansOpen(true)}
            >
              💎 Unlock with Pro
            </button>
          )}
          {isAdmin && (
            <button
              className="secondary-button page-action"
              type="button"
              onClick={() => setShowPublish(true)}
            >
              + Publish Blog
            </button>
          )}
        </div>
      </section>

      {!hasPro && (
        <section className="blog-pro-banner">
          <div className="blog-pro-banner-copy">
            <span className="sub-badge is-pro">PRO FEATURE</span>
            <strong>Preview headlines free — unlock full wallet impact &amp; action plans with Pro.</strong>
            <p>
              Know 10 days early when vegetable inflation, restaurant GST, or RBI repo rates are about to rise
              so you can protect your monthly budget before bills jump.
            </p>
          </div>
          <button
            type="button"
            className="primary-button blog-banner-btn"
            onClick={() => setPlansOpen(true)}
          >
            View Pro Plan (₹99/mo)
          </button>
        </section>
      )}

      <div className="faq-category-chips" role="tablist" aria-label="Blog categories" style={{ marginBottom: 14 }}>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat}
            className={`ls-chip${activeCategory === cat ? " is-active" : ""}`}
            onClick={() => setActiveCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <PageStatus loading={loading} error={error} onRetry={() => void load()} />

      {!loading && !error && blogs.length === 0 && (
        <section className="panel table-empty-state">
          <strong>No finance briefings published yet</strong>
          <p>Check back soon for daily inflation, tax, and RBI updates.</p>
        </section>
      )}

      {!loading && !error && blogs.length > 0 && (
        <div className="blog-grid">
          {blogs.map((post) => (
            <article key={post.id} className={`blog-card impact-${post.impact_level}`}>
              <div className="blog-card-top">
                <span className={`blog-impact-pill is-${post.impact_level}`}>
                  {IMPACT_LABELS[post.impact_level] || post.impact_level}
                </span>
                <span className="blog-cat-tag">{post.category}</span>
                {post.is_locked && <span className="blog-lock-pill">🔒 Pro</span>}
              </div>

              <h3>{post.title}</h3>
              <p className="blog-teaser">{post.teaser}</p>

              <div className="blog-meta-row">
                <span>{post.source_name}</span>
                {post.effective_date && <span>Impact date: {post.effective_date}</span>}
              </div>

              <div className="blog-card-footer">
                <span className="blog-inside-note">
                  {post.wallet_impact_count} wallet impacts · {post.action_tips_count} action tips
                </span>
                <button
                  type="button"
                  className={post.is_locked ? "sub-cta is-pro blog-read-btn" : "primary-button blog-read-btn"}
                  disabled={detailLoading}
                  onClick={() => void openArticle(post)}
                >
                  {post.is_locked ? "🔒 Read with Pro" : "Read Full Guide →"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedBlog &&
        createPortal(
          <div
            className="ds-modal-backdrop ds-platform-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="blog-detail-title"
            onClick={() => setSelectedBlog(null)}
          >
            <div className="ds-modal ds-platform-modal" onClick={(e) => e.stopPropagation()}>
              <div className="ds-platform-header">
                <div>
                  <span className="ds-platform-eyebrow">
                    {selectedBlog.category.toUpperCase()} · {IMPACT_LABELS[selectedBlog.impact_level] || selectedBlog.impact_level}
                  </span>
                  <h2 id="blog-detail-title">{selectedBlog.title}</h2>
                  <p>
                    {selectedBlog.source_name}
                    {selectedBlog.effective_date ? ` · Effective ${selectedBlog.effective_date}` : ""}
                  </p>
                </div>
                <button
                  className="icon-close-button"
                  type="button"
                  aria-label="Close"
                  onClick={() => setSelectedBlog(null)}
                >
                  ×
                </button>
              </div>

              <div className="ds-platform-body">
                <p className="blog-detail-teaser">{selectedBlog.teaser}</p>

                {selectedBlog.is_locked ? (
                  <div className="blog-paywall-box">
                    <div className="blog-blurred-preview" aria-hidden="true">
                      <p>
                        Detailed analysis of how upcoming changes affect monthly household groceries,
                        restaurant GST bills, floating-rate EMIs, and savings buffers over the next 30 days.
                      </p>
                      <p>
                        Actionable step-by-step checklist tailored for Finubria budgets &amp; cash flow.
                      </p>
                    </div>
                    <div className="blog-paywall-overlay">
                      <span className="sub-badge is-pro">🔒 PRO EXCLUSIVE</span>
                      <h3>Unlock Full Wallet Impact &amp; Action Plan</h3>
                      <p>
                        Finance Pulse full briefings are part of <strong>Finubria Pro</strong> (₹99/mo).
                      </p>
                      <button
                        type="button"
                        className="sub-cta is-pro blog-paywall-btn"
                        onClick={() => {
                          setSelectedBlog(null);
                          setPlansOpen(true);
                        }}
                      >
                        See Pro Plan &amp; Benefits
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="blog-detail-body">
                      {selectedBlog.body.split("\n\n").map((para, i) => (
                        <p key={i}>{para}</p>
                      ))}
                    </div>

                    {selectedBlog.wallet_impact.length > 0 && (
                      <section className="info-section-block is-highlighted">
                        <h3>How This Hits Your Wallet</h3>
                        <ul className="blog-bullet-list">
                          {selectedBlog.wallet_impact.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {selectedBlog.action_tips.length > 0 && (
                      <section className="info-section-block">
                        <h3>Smart Actions to Take</h3>
                        <ul className="blog-bullet-list">
                          {selectedBlog.action_tips.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </>
                )}
              </div>

              <div className="ds-platform-footer">
                <span className="ds-platform-foot-note">
                  Informational market &amp; policy summary — verify final tax/rate terms before acting.
                </span>
                <button type="button" className="secondary-button" onClick={() => setSelectedBlog(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {showPublish &&
        createPortal(
          <div
            className="ds-modal-backdrop ds-platform-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Publish Finance Pulse Blog"
            onClick={() => setShowPublish(false)}
          >
            <div className="ds-modal ds-platform-modal" onClick={(e) => e.stopPropagation()}>
              <div className="ds-platform-header">
                <div>
                  <span className="ds-platform-eyebrow">ADMIN PUBLISHER</span>
                  <h2>Publish Daily Finance Blog</h2>
                  <p>Teaser is shown free; full body, wallet impact &amp; tips stay Pro-gated.</p>
                </div>
                <button className="icon-close-button" type="button" onClick={() => setShowPublish(false)}>
                  ×
                </button>
              </div>
              <form id="blog-pub-form" className="ds-platform-body qa-form" onSubmit={(e) => void handlePublish(e)}>
                <label className="qa-field">
                  <span>Headline *</span>
                  <input type="text" required value={pubTitle} onChange={(e) => setPubTitle(e.target.value)} />
                </label>
                <div className="qa-grid">
                  <label className="qa-field">
                    <span>Category</span>
                    <input type="text" value={pubCategory} onChange={(e) => setPubCategory(e.target.value)} />
                  </label>
                  <label className="qa-field">
                    <span>Impact Level</span>
                    <select value={pubImpact} onChange={(e) => setPubImpact(e.target.value as "high" | "medium" | "info")}>
                      <option value="high">High Impact</option>
                      <option value="medium">Moderate Impact</option>
                      <option value="info">Good to Know</option>
                    </select>
                  </label>
                  <label className="qa-field">
                    <span>Effective Date</span>
                    <input type="date" value={pubDate} onChange={(e) => setPubDate(e.target.value)} />
                  </label>
                </div>
                <label className="qa-field">
                  <span>Short Teaser (visible to Free &amp; Plus) *</span>
                  <input type="text" maxLength={320} required value={pubTeaser} onChange={(e) => setPubTeaser(e.target.value)} />
                </label>
                <label className="qa-field">
                  <span>Full Analysis Body (Pro-only) *</span>
                  <textarea
                    rows={4}
                    required
                    value={pubBody}
                    onChange={(e) => setPubBody(e.target.value)}
                    style={{ width: "100%", padding: 10, borderRadius: 9, border: "1px solid #cbd9ee", font: "inherit" }}
                  />
                </label>
                <label className="qa-field">
                  <span>Wallet Impact bullets (one per line)</span>
                  <textarea
                    rows={3}
                    value={pubWallet}
                    onChange={(e) => setPubWallet(e.target.value)}
                    style={{ width: "100%", padding: 10, borderRadius: 9, border: "1px solid #cbd9ee", font: "inherit" }}
                  />
                </label>
                <label className="qa-field">
                  <span>Smart Action Tips (one per line)</span>
                  <textarea
                    rows={3}
                    value={pubTips}
                    onChange={(e) => setPubTips(e.target.value)}
                    style={{ width: "100%", padding: 10, borderRadius: 9, border: "1px solid #cbd9ee", font: "inherit" }}
                  />
                </label>
              </form>
              <div className="ds-platform-footer">
                <span className="ds-platform-foot-note">Published live immediately to PostgreSQL</span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="secondary-button" onClick={() => setShowPublish(false)}>
                    Cancel
                  </button>
                  <button type="submit" form="blog-pub-form" className="primary-button" disabled={publishing}>
                    {publishing ? "Publishing…" : "Publish Blog"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <Suspense fallback={null}>
        {plansOpen && <SubscriptionsModal open={plansOpen} onClose={() => setPlansOpen(false)} />}
      </Suspense>
    </>
  );
}
