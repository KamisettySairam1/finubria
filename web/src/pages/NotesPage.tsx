import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../app/SessionContext";
import { useI18n } from "../i18n/I18nContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { useConfirmDialog } from "../components/ui/ConfirmDialogService";
import {
  createNote,
  deleteNote,
  fetchNotes,
  updateNote,
  type NoteColor,
  type NoteItem,
  type NoteUsage,
} from "../features/notes/api";
import { getSwr, setSwr } from "../shared/swrCache";

const SubscriptionsModal = lazy(() =>
  import("../features/subscriptions/SubscriptionsModal").then((m) => ({
    default: m.SubscriptionsModal,
  })),
);

const COLOR_OPTIONS: { key: NoteColor; label: string }[] = [
  { key: "default", label: "Classic" },
  { key: "amber", label: "Amber" },
  { key: "mint", label: "Mint" },
  { key: "sky", label: "Sky" },
  { key: "lavender", label: "Lavender" },
  { key: "rose", label: "Rose" },
];

const STARTER_NOTES: { title: string; body: string; color: NoteColor }[] = [
  {
    title: "Monthly budget plan",
    body: "Fixed bills:\n• Rent:\n• Utilities / Wi-Fi:\n• EMIs:\n\nSavings target:\n• SIP:\n• Emergency fund:\n",
    color: "mint",
  },
  {
    title: "Loan & EMI checklist",
    body: "Active loans to review this month:\n• Bank / Lender:\n• Interest rate:\n• Prepayment goal:\n",
    color: "sky",
  },
  {
    title: "Financial ideas & reminders",
    body: "• Tax saving investments before March\n• Review unused subscriptions\n• Insurance renewal dates\n",
    color: "amber",
  },
];

function formatRelativeDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  const timeStr = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Today, ${timeStr}`;
  if (isYesterday) return `Yesterday, ${timeStr}`;
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function wordCountOf(text: string) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function NotesPage() {
  const { csrfToken } = useSession();
  const { t } = useI18n();
  const { showAlert } = useCustomAlert();
  const { confirm } = useConfirmDialog();

  const cachedNotes = getSwr<{ results: NoteItem[]; usage: NoteUsage }>("notes");
  const [notes, setNotes] = useState<NoteItem[]>(() => cachedNotes?.results ?? []);
  const [usage, setUsage] = useState<NoteUsage>(
    () =>
      cachedNotes?.usage ?? {
        used: 0,
        max_notes: 10,
        is_unlimited: false,
        can_create: true,
        remaining: 10,
        plan_name: "Free",
        plan_slug: "free",
      },
  );
  const [loading, setLoading] = useState(() => !cachedNotes);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | "new" | null>(null);
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);

  // Draft editor state
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftColor, setDraftColor] = useState<NoteColor>("default");
  const [draftPinned, setDraftPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "dirty">("idle");
  const [plansOpen, setPlansOpen] = useState(false);
  const [colorPaletteOpen, setColorPaletteOpen] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);

  const activeNote = useMemo(
    () => (selectedId && selectedId !== "new" ? notes.find((n) => n.id === selectedId) ?? null : null),
    [notes, selectedId],
  );

  const loadNotes = useCallback(async (q = "", keepSelection = true) => {
    try {
      const data = await fetchNotes(q);
      setNotes(data.results || []);
      if (data.usage) setUsage(data.usage);
      if (!q) setSwr("notes", { results: data.results || [], usage: data.usage });
      if (!keepSelection) return;
      setSelectedId((curr) => {
        if (curr === "new") return "new";
        if (curr && (data.results || []).some((n) => n.id === curr)) return curr;
        return null;
      });
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not load notes.", "error");
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadNotes(search, true);
    }, search ? 200 : 0);
    return () => window.clearTimeout(timer);
  }, [search, loadNotes]);

  // Gentle cross-device sync only when user is not actively editing dirty content
  useEffect(() => {
    const onSync = () => {
      if (!dirtyRef.current && !saving) {
        void loadNotes(search, true);
      }
    };
    window.addEventListener("app:sync-tick", onSync);
    return () => window.removeEventListener("app:sync-tick", onSync);
  }, [loadNotes, search, saving]);

  // Lock page scroll while mobile full-screen note editor is open
  useEffect(() => {
    if (!mobileEditorOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileEditorOpen]);

  const hydrateDraft = useCallback((note: NoteItem | null) => {
    setDraftTitle(note?.title ?? "");
    setDraftBody(note?.body ?? "");
    setDraftColor(note?.color ?? "default");
    setDraftPinned(Boolean(note?.is_pinned));
    dirtyRef.current = false;
    setSaveState(note ? "saved" : "idle");
    setColorPaletteOpen(false);
  }, []);

  const persistDraft = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!csrfToken) return false;
      const trimmedTitle = draftTitle.trim();
      const hasContent = trimmedTitle.length > 0 || draftBody.trim().length > 0;
      if (!hasContent) {
        if (!silent) {
          showAlert(
            t("notes.emptyValidation", "Write a title or some text before saving."),
            "warning",
          );
        }
        return false;
      }

      setSaving(true);
      setSaveState("saving");
      try {
        if (selectedId === "new" || !selectedId) {
          const res = await createNote(
            {
              title: draftTitle,
              body: draftBody,
              color: draftColor,
              is_pinned: draftPinned,
            },
            csrfToken,
          );
          setNotes((prev) => {
            const next = [res.note, ...prev.filter((n) => n.id !== res.note.id)];
            return next.sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned));
          });
          setUsage(res.usage);
          dirtyRef.current = false;
          setSaveState("saved");
          if (!silent) {
            showAlert(t("notes.created", "Note saved."), "success");
            setMobileEditorOpen(false);
            setSelectedId(null);
            hydrateDraft(null);
          } else {
            setSelectedId(res.note.id);
          }
          return true;
        } else {
          const res = await updateNote(
            selectedId,
            {
              title: draftTitle,
              body: draftBody,
              color: draftColor,
              is_pinned: draftPinned,
            },
            csrfToken,
          );
          setNotes((prev) => {
            const next = prev.map((n) => (n.id === res.note.id ? res.note : n));
            return next.sort((a, b) => {
              if (a.is_pinned !== b.is_pinned) return Number(b.is_pinned) - Number(a.is_pinned);
              return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
            });
          });
          setUsage(res.usage);
          dirtyRef.current = false;
          setSaveState("saved");
          if (!silent) {
            showAlert(t("notes.saved", "Changes saved."), "success");
            setMobileEditorOpen(false);
            setSelectedId(null);
            hydrateDraft(null);
          }
          return true;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not save note.";
        setSaveState("dirty");
        showAlert(msg, "error");
        if (/limit reached/i.test(msg)) {
          setPlansOpen(true);
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [csrfToken, draftBody, draftColor, draftPinned, draftTitle, selectedId, showAlert, t],
  );

  // Debounced auto-save for existing notes while typing
  useEffect(() => {
    if (!dirtyRef.current || selectedId === "new" || !selectedId) return;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      void persistDraft(true);
    }, 1200);
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [draftTitle, draftBody, draftColor, draftPinned, selectedId, persistDraft]);

  // Ctrl+S / Cmd+S immediate save & Escape closes mobile editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && selectedId) {
        e.preventDefault();
        void persistDraft(false);
      } else if (e.key === "Escape" && mobileEditorOpen) {
        e.preventDefault();
        void handleBackMobile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleSelectNote = async (note: NoteItem) => {
    if (dirtyRef.current && selectedId && selectedId !== note.id && selectedId !== "new") {
      await persistDraft(true);
    }
    setSelectedId(note.id);
    hydrateDraft(note);
    if (window.innerWidth <= 860) {
      setMobileEditorOpen(true);
    }
  };

  const handleNewNote = async (starter?: { title: string; body: string; color: NoteColor }) => {
    if (!usage.can_create) {
      showAlert(
        t(
          "notes.limitReached",
          `You've reached your ${usage.plan_name} limit (${usage.max_notes} notes). Delete an old note or upgrade for more.`,
        ),
        "warning",
      );
      setPlansOpen(true);
      return;
    }
    if (dirtyRef.current && selectedId && selectedId !== "new") {
      await persistDraft(true);
    }
    setSelectedId("new");
    setDraftTitle(starter?.title ?? "");
    setDraftBody(starter?.body ?? "");
    setDraftColor(starter?.color ?? "default");
    setDraftPinned(false);
    dirtyRef.current = Boolean(starter);
    setSaveState(starter ? "dirty" : "idle");
    setColorPaletteOpen(false);
    if (window.innerWidth <= 860) {
      setMobileEditorOpen(true);
    }
    window.setTimeout(() => titleInputRef.current?.focus(), 60);
  };

  const handleBackMobile = async () => {
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    if (dirtyRef.current && (draftTitle.trim() || draftBody.trim())) {
      await persistDraft(true);
    }
    setMobileEditorOpen(false);
  };

  const handleTogglePin = async () => {
    const nextPinned = !draftPinned;
    setDraftPinned(nextPinned);
    if (selectedId && selectedId !== "new" && csrfToken) {
      try {
        const res = await updateNote(selectedId, { is_pinned: nextPinned }, csrfToken);
        setNotes((prev) =>
          prev
            .map((n) => (n.id === res.note.id ? res.note : n))
            .sort((a, b) => {
              if (a.is_pinned !== b.is_pinned) return Number(b.is_pinned) - Number(a.is_pinned);
              return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
            }),
        );
        setUsage(res.usage);
      } catch (err) {
        setDraftPinned(!nextPinned);
        showAlert(err instanceof Error ? err.message : "Could not pin note.", "error");
      }
    } else {
      dirtyRef.current = true;
      setSaveState("dirty");
    }
  };

  const handleDeleteActive = async () => {
    if (!selectedId || selectedId === "new" || !csrfToken) {
      setSelectedId(null);
      setMobileEditorOpen(false);
      hydrateDraft(null);
      return;
    }
    const ok = await confirm({
      title: t("notes.deleteTitle", "Delete note?"),
      message: t("notes.deleteMsg", "This note will be removed and will free up space in your plan."),
      confirmLabel: t("common.delete", "Delete"),
      cancelLabel: t("common.cancel", "Cancel"),
    });
    if (!ok) return;
    try {
      const res = await deleteNote(selectedId, csrfToken);
      setNotes((prev) => prev.filter((n) => n.id !== selectedId));
      setUsage(res.usage);
      setSelectedId(null);
      setMobileEditorOpen(false);
      hydrateDraft(null);
      showAlert(t("notes.deleted", "Note deleted."), "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not delete note.", "error");
    }
  };

  const markDirty = () => {
    dirtyRef.current = true;
    setSaveState("dirty");
  };

  const pinnedNotes = useMemo(() => notes.filter((n) => n.is_pinned), [notes]);
  const otherNotes = useMemo(() => notes.filter((n) => !n.is_pinned), [notes]);

  const pctUsed = usage.is_unlimited || usage.max_notes <= 0
    ? 0
    : Math.min(100, Math.round((usage.used / usage.max_notes) * 100));
  const quotaState = usage.is_unlimited
    ? ""
    : usage.used >= usage.max_notes
      ? " is-full"
      : pctUsed >= 80
        ? " is-near"
        : "";

  const liveChars = draftBody.length;
  const liveWords = wordCountOf(draftBody);

  const renderNoteCard = (note: NoteItem) => {
    const title = note.title.trim() || t("notes.untitled", "Untitled note");
    const snippet = note.body.trim().replace(/\s+/g, " ") || t("notes.noContent", "No additional text");
    return (
      <button
        key={note.id}
        type="button"
        className={`note-card tint-${note.color}${selectedId === note.id ? " is-selected" : ""}`}
        onClick={() => void handleSelectNote(note)}
      >
        <div className="note-card-top">
          <h3 className="note-card-title">{title}</h3>
          {note.is_pinned && (
            <span className="note-card-pin" title={t("notes.pinned", "Pinned")} aria-label="Pinned">
              📌
            </span>
          )}
        </div>
        <p className="note-card-snippet">{snippet}</p>
        <div className="note-card-meta">
          <span>{formatRelativeDate(note.updated_at)}</span>
          <span>{note.word_count} {note.word_count === 1 ? "word" : "words"}</span>
        </div>
      </button>
    );
  };

  const renderEditorInner = (isMobileOverlay: boolean) => (
    <>
      <div className="notes-editor-toolbar">
        <div className="notes-editor-toolbar-left">
          {isMobileOverlay && (
            <button
              type="button"
              className="notes-back-btn"
              onClick={() => void handleBackMobile()}
              aria-label="Back to notes list"
            >
              ‹ {t("notes.title", "Notes")}
            </button>
          )}
          <span
            className={`notes-status-chip${
              saveState === "saved" ? " is-saved" : saveState === "dirty" ? " is-dirty" : ""
            }`}
          >
            {saveState === "saving"
              ? t("notes.saving", "Saving…")
              : saveState === "saved"
                ? t("notes.savedChip", "Saved")
                : saveState === "dirty"
                  ? t("notes.unsaved", "Unsaved")
                  : t("notes.newNote", "New note")}
          </span>
        </div>

        <div className="notes-editor-toolbar-right">
          <button
            type="button"
            className={`notes-tool-btn${colorPaletteOpen ? " is-active" : ""}`}
            onClick={() => setColorPaletteOpen((v) => !v)}
            title={t("notes.color", "Note color")}
            aria-label={t("notes.color", "Note color")}
          >
            🎨
          </button>
          <button
            type="button"
            className={`notes-tool-btn${draftPinned ? " is-active" : ""}`}
            onClick={() => void handleTogglePin()}
            title={draftPinned ? t("notes.unpin", "Unpin") : t("notes.pin", "Pin")}
            aria-label={draftPinned ? t("notes.unpin", "Unpin") : t("notes.pin", "Pin")}
          >
            📌
          </button>
          {selectedId !== "new" && (
            <button
              type="button"
              className="notes-tool-btn is-danger"
              onClick={() => void handleDeleteActive()}
              title={t("common.delete", "Delete")}
              aria-label={t("common.delete", "Delete")}
            >
              🗑
            </button>
          )}
          <button
            type="button"
            className="notes-save-btn"
            disabled={saving || (!draftTitle.trim() && !draftBody.trim())}
            onClick={() => void persistDraft(false)}
          >
            {saving ? t("notes.saving", "Saving…") : t("common.save", "Save")}
          </button>
        </div>
      </div>

      {colorPaletteOpen && (
        <div className="notes-color-row" role="group" aria-label={t("notes.color", "Note color")}>
          {COLOR_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`notes-color-dot dot-${opt.key}${draftColor === opt.key ? " is-active" : ""}`}
              title={opt.label}
              aria-label={`Color ${opt.label}`}
              onClick={() => {
                setDraftColor(opt.key);
                markDirty();
              }}
            />
          ))}
        </div>
      )}

      <div className="notes-editor-body-wrap">
        <input
          ref={titleInputRef}
          type="text"
          className="notes-title-input"
          placeholder={t("notes.titlePlaceholder", "Title")}
          value={draftTitle}
          maxLength={200}
          onChange={(e) => {
            setDraftTitle(e.target.value);
            markDirty();
          }}
        />
        <div className="notes-meta-line">
          {activeNote ? formatRelativeDate(activeNote.updated_at) : t("notes.justNow", "Draft")} ·{" "}
          {liveWords} {liveWords === 1 ? "word" : "words"} · {liveChars.toLocaleString()} chars ·{" "}
          {t("notes.unlimitedChars", "Unlimited length")}
        </div>
        <textarea
          className="notes-body-textarea"
          placeholder={t("notes.bodyPlaceholder", "Start typing your note…")}
          value={draftBody}
          onChange={(e) => {
            setDraftBody(e.target.value);
            markDirty();
          }}
        />
      </div>
    </>
  );

  return (
    <section className="notes-shell" aria-label={t("notes.title", "Notes")}>
      <header className="notes-header">
        <div className="notes-header-left">
          <h1>{t("notes.title", "Notes")}</h1>
          <p className="notes-header-sub">
            {t("notes.subtitle", "Your private finance & everyday scratchpad — unlimited characters.")}
          </p>
        </div>
        <div className="notes-header-right">
          <button
            type="button"
            className={`notes-quota-pill${quotaState}`}
            onClick={() => setPlansOpen(true)}
            title={t("notes.viewPlans", "View plan limits")}
          >
            <span>
              {usage.is_unlimited
                ? `${usage.used} · ∞ ${usage.plan_name}`
                : `${usage.used} / ${usage.max_notes} · ${usage.plan_name}`}
            </span>
          </button>
          <button
            type="button"
            className={`notes-new-btn${!usage.can_create ? " is-upgrade" : ""}`}
            onClick={() => void handleNewNote()}
          >
            <span aria-hidden="true">{usage.can_create ? "＋" : "⬆"}</span>
            <span>
              {usage.can_create
                ? t("notes.newNote", "New note")
                : t("notes.upgradeBtn", "Upgrade for more")}
            </span>
          </button>
        </div>
      </header>

      <div className="notes-workspace">
        <aside className="notes-sidebar" aria-label="Saved notes">
          <div className="notes-search-wrap">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              className="notes-search-input"
              placeholder={t("notes.searchPlaceholder", "Search notes…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="notes-search-clear"
                aria-label="Clear search"
                onClick={() => setSearch("")}
              >
                ×
              </button>
            )}
          </div>

          {!usage.is_unlimited && (
            <div className="notes-meter-track" aria-label={`${usage.used} of ${usage.max_notes} notes used`}>
              <div className={`notes-meter-fill${quotaState}`} style={{ width: `${pctUsed}%` }} />
            </div>
          )}

          {!usage.is_unlimited && usage.used >= usage.max_notes && (
            <div className="notes-limit-banner">
              <span>
                {t("notes.limitShort", `${usage.plan_name} limit reached (${usage.max_notes}).`)}
              </span>
              <button type="button" onClick={() => setPlansOpen(true)}>
                {t("notes.plansCta", "Plans")}
              </button>
            </div>
          )}

          <div className="notes-list-scroll">
            {loading ? (
              <div className="notes-empty-list">
                <p>{t("common.loading", "Loading…")}</p>
              </div>
            ) : notes.length === 0 ? (
              <div className="notes-empty-list">
                <span className="notes-empty-emoji" aria-hidden="true">📝</span>
                <strong>
                  {search ? t("notes.noMatches", "No matching notes") : t("notes.emptyTitle", "No notes yet")}
                </strong>
                <p>
                  {search
                    ? t("notes.tryAnother", "Try a different keyword.")
                    : t("notes.emptyDesc", "Tap New note to jot down budgets, loan details, or anything on your mind.")}
                </p>
              </div>
            ) : (
              <>
                {pinnedNotes.length > 0 && (
                  <>
                    <div className="notes-section-label">{t("notes.pinned", "Pinned")}</div>
                    {pinnedNotes.map(renderNoteCard)}
                  </>
                )}
                {otherNotes.length > 0 && (
                  <>
                    {pinnedNotes.length > 0 && (
                      <div className="notes-section-label">{t("notes.allNotes", "Notes")}</div>
                    )}
                    {otherNotes.map(renderNoteCard)}
                  </>
                )}
              </>
            )}
          </div>
        </aside>

        {/* Desktop split-pane editor */}
        {!mobileEditorOpen && (
          <div className={`notes-editor-pane tint-${draftColor}`}>
            {selectedId ? (
              renderEditorInner(false)
            ) : (
              <div className="notes-editor-empty">
                <span className="notes-empty-emoji" aria-hidden="true">✨</span>
                <h2>{t("notes.pickPrompt", "Select a note or start fresh")}</h2>
                <p>
                  {t(
                    "notes.pickPromptDesc",
                    "Write as much as you want with no character limit. Free: 10 notes · Plus: 50 notes · Pro: Unlimited.",
                  )}
                </p>
                {usage.can_create && (
                  <div className="notes-starter-row">
                    {STARTER_NOTES.map((starter) => (
                      <button
                        key={starter.title}
                        type="button"
                        className="notes-starter-chip"
                        onClick={() => void handleNewNote(starter)}
                      >
                        + {starter.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile floating compose button */}
      <button
        type="button"
        className={`notes-mobile-fab${!usage.can_create ? " is-upgrade" : ""}`}
        aria-label={usage.can_create ? t("notes.newNote", "New note") : t("notes.upgradeBtn", "Upgrade")}
        onClick={() => void handleNewNote()}
      >
        <span aria-hidden="true">{usage.can_create ? "＋" : "⬆"}</span>
        <span>{usage.can_create ? t("notes.newNote", "New note") : t("notes.plansCta", "Plans")}</span>
      </button>

      {/* Mobile full-screen native Notes editor */}
      {mobileEditorOpen &&
        selectedId &&
        createPortal(
          <div className={`notes-editor-mobile tint-${draftColor}`} role="dialog" aria-modal="true" aria-label="Note editor">
            {renderEditorInner(true)}
          </div>,
          document.body,
        )}

      <Suspense fallback={null}>
        {plansOpen && <SubscriptionsModal open={plansOpen} onClose={() => setPlansOpen(false)} />}
      </Suspense>
    </section>
  );
}
