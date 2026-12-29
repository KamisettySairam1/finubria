import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n/I18nContext";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import { fetchReleaseNotes, type ReleaseNoteItem } from "./api";

type Props = {
  open: boolean;
  onClose: () => void;
  highlightVersion?: string;
};

const CHANGE_BADGE_LABELS: Record<string, string> = {
  new: "New",
  improved: "Improved",
  fixed: "Fixed",
  security: "Security",
};

export function ReleaseNotesModal({ open, onClose, highlightVersion }: Props) {
  const { language, t, trDb } = useI18n();
  const [items, setItems] = useState<ReleaseNoteItem[]>([]);
  const [expanded, setExpanded] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useModalScrollLock(open, onClose);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchReleaseNotes(language, ctrl.signal)
      .then((res) => {
        setItems(res.results || []);
        const initial =
          (highlightVersion && res.results.find((r) => r.version === highlightVersion)?.version) ||
          res.results.find((r) => r.is_latest)?.version ||
          res.results[0]?.version ||
          "";
        setExpanded(initial);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load release notes.");
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open, language, highlightVersion]);

  if (!open) return null;

  return createPortal(
    <div
      className="ds-modal-backdrop ds-platform-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rn-modal-title"
      onClick={onClose}
    >
      <div className="ds-modal ds-platform-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ds-platform-header">
          <div>
            <span className="ds-platform-eyebrow">🚀 UPDATES</span>
            <h2 id="rn-modal-title">{t("release.title", "What's New in DhanSetu")}</h2>
            <p>{t("release.subtitle", "Release notes loaded live from database.")}</p>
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
          {loading && <div className="ds-platform-state">{t("common.loading", "Loading…")}</div>}
          {error && <div className="inline-alert" role="alert">{error}</div>}
          {!loading && !error && items.length === 0 && (
            <div className="ds-platform-state">No release notes published yet.</div>
          )}

          <div className="rn-accordion-list">
            {items.map((note) => {
              const isOpen = expanded === note.version;
              return (
                <article
                  key={note.id}
                  className={`rn-item${isOpen ? " is-open" : ""}${note.is_latest ? " is-latest" : ""}`}
                >
                  <button
                    type="button"
                    className="rn-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? "" : note.version)}
                  >
                    <div className="rn-trigger-main">
                      <div className="rn-version-row">
                        <span className="rn-version-pill">{note.version}</span>
                        {note.is_latest && (
                          <span className="rn-latest-badge">{t("common.latest", "Latest")}</span>
                        )}
                        <span className="rn-date">{note.released_at}</span>
                      </div>
                      <strong>{trDb("release_note", note.version, "title", note.title)}</strong>
                    </div>
                    <span className="rn-chevron" aria-hidden="true">▾</span>
                  </button>

                  {isOpen && (
                    <div className="rn-panel">
                      {note.summary && (
                        <p className="rn-summary">
                          {trDb("release_note", note.version, "summary", note.summary)}
                        </p>
                      )}
                      <ul className="rn-changes">
                        {note.changes.map((change, idx) => (
                          <li key={idx} className="rn-change-row">
                            <span className={`rn-type-badge type-${(change.type || "new").toLowerCase()}`}>
                              {CHANGE_BADGE_LABELS[(change.type || "new").toLowerCase()] || change.type}
                            </span>
                            <span>{change.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            {items[0] ? `Current release: ${items[0].version}` : "DhanSetu"}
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
