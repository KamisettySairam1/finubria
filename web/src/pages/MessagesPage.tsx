import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { MediaPreviewModal, type PreviewMediaItem } from "../components/ui/MediaPreviewModal";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { useModalScrollLock } from "../components/ui/useModalScrollLock";
import { useFeatureConfig } from "../app/FeatureConfigContext";
import { useSession } from "../app/SessionContext";
import { apiRequest } from "../shared/api";
import { getSwr, setSwr } from "../shared/swrCache";

type Thread = {
  id: string;
  display_id: string;
  partner_username: string;
  partner_display_id: string;
  partner_display_name: string;
  context_label: string;
  last_message: { preview: string; sender_username: string; created_at: string } | null;
  unread_count: number;
};

type PendingFile = {
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
};

type Message = {
  id: string;
  sender_username: string;
  sender_display_name: string;
  is_mine: boolean;
  text: string;
  has_attachment?: boolean;
  attachment_name?: string;
  attachment_mime?: string;
  created_at: string;
  // Client-only optimistic send tracking (cleared cleanly on refresh)
  localStatus?: "sending" | "failed";
  retryPayload?: { text: string; file: PendingFile | null };
};

type LookupResult = {
  found: boolean;
  username?: string;
  display_name?: string;
  display_id?: string;
  existing_thread_id?: string | null;
  detail: string;
};

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ""));
    r.onerror = () => reject(new Error("Could not read file."));
    r.readAsDataURL(file);
  });
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function MessagesPage() {
  const { csrfToken, user } = useSession();
  const { getMeta } = useFeatureConfig();
  const meta = getMeta("messages");
  const { showAlert } = useCustomAlert();
  const [searchParams, setSearchParams] = useSearchParams();

  const [threads, setThreads] = useState<Thread[]>(() => getSwr<Thread[]>("messages:threads") ?? []);
  const [chatSearch, setChatSearch] = useState("");
  const [active, setActive] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [redisActive, setRedisActive] = useState(false);

  // "+ New chat" popup modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [startingChat, setStartingChat] = useState(false);

  const [pendingFile, setPendingFile] = useState<PendingFile | null>(null);
  const [previewMedia, setPreviewMedia] = useState<PreviewMediaItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const signalVersionRef = useRef<string | null>(null);
  const handledToRef = useRef<string>("");

  const closeNewChat = useCallback(() => {
    setNewChatOpen(false);
    setLookup(null);
    setNewUsername("");
  }, []);
  useModalScrollLock(newChatOpen, closeNewChat);

  // Hide floating Calculator & AI FABs on mobile while inside active DM chat
  useEffect(() => {
    if (active) {
      document.body.classList.add("in-chat-view");
    } else {
      document.body.classList.remove("in-chat-view");
    }
    return () => {
      document.body.classList.remove("in-chat-view");
    };
  }, [active]);

  const loadThreads = useCallback(async (signal?: AbortSignal): Promise<Thread[]> => {
    try {
      const list = await apiRequest<Thread[]>("/messaging/threads/", { signal });
      setThreads(list);
      setSwr("messages:threads", list);
      return list;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadThreads(controller.signal);
    return () => controller.abort();
  }, [loadThreads]);

  // Auto-verify & open chat when arriving via /messages?to=<username>&prefill=Hi! (e.g. from Recovery Agents)
  useEffect(() => {
    const rawTo = (searchParams.get("to") || "").trim().replace(/^@/, "");
    const prefill = searchParams.get("prefill") || "";
    if (!rawTo || handledToRef.current === rawTo.toLowerCase()) return;
    handledToRef.current = rawTo.toLowerCase();

    void (async () => {
      try {
        const verified = await apiRequest<LookupResult>(
          `/messaging/lookup/?username=${encodeURIComponent(rawTo)}`,
        );
        if (!verified.found || !verified.username) {
          showAlert(verified.detail || `User '@${rawTo}' does not exist.`, "warning");
          return;
        }
        const thread = await apiRequest<Thread>("/messaging/threads/", {
          method: "POST",
          csrfToken,
          body: { recipient_username: verified.username },
        });
        setThreads((curr) => {
          const exists = curr.some((t) => t.id === thread.id);
          return exists ? curr.map((t) => (t.id === thread.id ? thread : t)) : [thread, ...curr];
        });
        setActive(thread);
        if (prefill) setDraft(prefill);
        searchParams.delete("to");
        searchParams.delete("prefill");
        setSearchParams(searchParams, { replace: true });
      } catch (err) {
        showAlert(err instanceof Error ? err.message : "Could not open chat with this user.", "error");
      }
    })();
  }, [searchParams, setSearchParams, csrfToken, showAlert]);

  const fetchMessages = useCallback(async (threadId: string, signal?: AbortSignal) => {
    try {
      const serverMsgs = await apiRequest<Message[]>(
        `/messaging/threads/${threadId}/messages/`,
        { signal },
      );
      setMessages((curr) => {
        // Keep any in-flight or failed optimistic bubbles visible until sent or refreshed
        const localOnly = curr.filter((m) => m.localStatus === "sending" || m.localStatus === "failed");
        return [...serverMsgs, ...localOnly];
      });
    } catch {
      // ignore transient poll errors
    }
  }, []);

  // Load initial messages & run lightweight Redis-backed real-time signal polling
  useEffect(() => {
    if (!active) {
      setMessages([]);
      setRedisActive(false);
      signalVersionRef.current = null;
      return;
    }
    const threadId = active.id;
    const controller = new AbortController();
    let cancelled = false;
    signalVersionRef.current = null;

    void fetchMessages(threadId, controller.signal);

    const checkSignal = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        const sig = await apiRequest<{ version: string; redis_active: boolean }>(
          `/messaging/threads/${threadId}/signal/`,
          { signal: controller.signal },
        );
        if (cancelled) return;
        setRedisActive(Boolean(sig.redis_active));
        if (signalVersionRef.current !== null && sig.version !== signalVersionRef.current) {
          await fetchMessages(threadId, controller.signal);
          void loadThreads(controller.signal);
        }
        signalVersionRef.current = sig.version;
      } catch {
        // ignore transient network errors
      }
    };

    void checkSignal();
    const timer = window.setInterval(() => void checkSignal(), 2000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [active?.id, fetchMessages, loadThreads]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, active?.id]);

  const filteredThreads = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.partner_display_name.toLowerCase().includes(q) ||
        t.partner_username.toLowerCase().includes(q) ||
        (t.last_message?.preview || "").toLowerCase().includes(q),
    );
  }, [threads, chatSearch]);

  async function handleVerify(e: FormEvent) {
    e.preventDefault();
    const cleaned = newUsername.trim().replace(/^@/, "");
    if (!cleaned) return;
    setVerifying(true);
    setLookup(null);
    try {
      const res = await apiRequest<LookupResult>(
        `/messaging/lookup/?username=${encodeURIComponent(cleaned)}`,
      );
      setLookup(res);
    } catch (err) {
      setLookup({
        found: false,
        detail: err instanceof Error ? err.message : "Could not verify username.",
      });
    } finally {
      setVerifying(false);
    }
  }

  async function handleStartVerifiedChat() {
    if (!lookup?.found || !lookup.username) return;
    setStartingChat(true);
    try {
      const thread = await apiRequest<Thread>("/messaging/threads/", {
        method: "POST",
        csrfToken,
        body: { recipient_username: lookup.username },
      });
      setThreads((curr) => {
        const exists = curr.some((t) => t.id === thread.id);
        return exists ? curr.map((t) => (t.id === thread.id ? thread : t)) : [thread, ...curr];
      });
      setActive(thread);
      closeNewChat();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not open chat.", "error");
    } finally {
      setStartingChat(false);
    }
  }

  async function dispatchOptimisticSend(
    threadId: string,
    tempId: string,
    text: string,
    file: PendingFile | null,
  ) {
    try {
      const body: Record<string, unknown> = { body: text };
      if (file) {
        body.attachment_data = file.dataUrl;
        body.attachment_name = file.name;
        body.attachment_mime = file.mime;
        body.attachment_size = file.size;
      }
      const saved = await apiRequest<Message>(`/messaging/threads/${threadId}/messages/`, {
        method: "POST",
        csrfToken,
        body,
      });
      setMessages((curr) =>
        curr.map((m) => (m.id === tempId ? { ...saved } : m)),
      );
      setThreads((curr) =>
        curr.map((t) =>
          t.id === threadId
            ? {
                ...t,
                last_message: {
                  preview: saved.text || `📎 ${saved.attachment_name || "Attachment"}`,
                  sender_username: saved.sender_username,
                  created_at: saved.created_at,
                },
              }
            : t,
        ),
      );
    } catch {
      setMessages((curr) =>
        curr.map((m) => (m.id === tempId ? { ...m, localStatus: "failed" } : m)),
      );
    }
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    const text = draft.trim();
    const file = pendingFile;
    if (!text && !file) return;

    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: Message = {
      id: tempId,
      sender_username: user?.username || "me",
      sender_display_name: user?.display_name || "You",
      is_mine: true,
      text,
      has_attachment: Boolean(file),
      attachment_name: file?.name,
      attachment_mime: file?.mime,
      created_at: new Date().toISOString(),
      localStatus: "sending",
      retryPayload: { text, file },
    };

    // Push immediately into UI & clear composer so chat feels instant!
    setMessages((curr) => [...curr, optimistic]);
    setDraft("");
    setPendingFile(null);
    if (fileRef.current) fileRef.current.value = "";

    // Send & store in background
    void dispatchOptimisticSend(active.id, tempId, text, file);
  }

  function handleRetry(msg: Message) {
    if (!active || !msg.retryPayload) return;
    setMessages((curr) =>
      curr.map((m) => (m.id === msg.id ? { ...m, localStatus: "sending" } : m)),
    );
    void dispatchOptimisticSend(
      active.id,
      msg.id,
      msg.retryPayload.text,
      msg.retryPayload.file,
    );
  }

  async function handlePickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      showAlert("Max file size is 3 MB.", "warning");
      e.target.value = "";
      return;
    }
    try {
      const dataUrl = await readAsDataUrl(file);
      setPendingFile({
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        dataUrl,
      });
    } catch {
      showAlert("Could not read file.", "error");
    }
  }

  async function openAttachment(msg: Message) {
    if (!active || msg.localStatus) return;
    try {
      const res = await apiRequest<{ name: string; mime: string; data_url: string }>(
        `/messaging/threads/${active.id}/messages/${msg.id}/attachment/`,
      );
      setPreviewMedia({ name: res.name, mime: res.mime, dataUrl: res.data_url });
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not open attachment.", "error");
    }
  }

  return (
    <>
      <section className={`page-heading wa-page-head${active ? " is-mobile-hidden" : ""}`}>
        <div>
          <p className="eyebrow">{String(meta.eyebrow || "MESSAGES")}</p>
          <h1>{String(meta.title || "Direct Messages")}</h1>
          <p className="welcome-copy">
            Private, encrypted 1-on-1 chats with verified Finubria members.
          </p>
        </div>
        <div className="page-heading-actions" style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setLookup(null);
              setNewUsername("");
              setNewChatOpen(true);
            }}
          >
            + New chat
          </button>
        </div>
      </section>

      <div className={`wa-shell${active ? " has-active" : ""}`}>
        {/* Left: Search chats + Conversation list */}
        <aside className="panel wa-sidebar">
          <div className="wa-sidebar-head">
            <strong>Chats</strong>
            <span className="display-id-pill">{filteredThreads.length}</span>
          </div>

          <div className="wa-sidebar-search">
            <input
              type="search"
              placeholder="Search chats…"
              aria-label="Search chats"
              value={chatSearch}
              onChange={(e) => setChatSearch(e.target.value)}
            />
          </div>

          <div className="wa-thread-list">
            {filteredThreads.length === 0 ? (
              <p className="approval-meta" style={{ padding: "12px 14px" }}>
                {chatSearch
                  ? "No matching conversations."
                  : "No conversations yet. Click + New chat above to start one."}
              </p>
            ) : (
              filteredThreads.map((t) => {
                const initials = (t.partner_display_name || t.partner_username).slice(0, 2).toUpperCase();
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`wa-thread-row${active?.id === t.id ? " active" : ""}`}
                    onClick={() => setActive(t)}
                  >
                    <span className="wa-avatar" aria-hidden="true">{initials}</span>
                    <div className="wa-thread-meta">
                      <div className="wa-thread-top">
                        <strong>{t.partner_display_name}</strong>
                        <small>{t.last_message ? formatTime(t.last_message.created_at) : ""}</small>
                      </div>
                      <div className="wa-thread-sub">
                        <span>{t.last_message?.preview || `@${t.partner_username}`}</span>
                        {t.unread_count > 0 && <span className="wa-unread">{t.unread_count}</span>}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right: Conversation pane */}
        <section className="panel wa-chat-pane">
          {!active ? (
            <div className="wa-empty">
              <h3>Select a chat or start a new one</h3>
              <p className="approval-meta">Click <strong>+ New chat</strong> at the top to verify a member and message instantly.</p>
            </div>
          ) : (
            <>
              <header className="wa-chat-header">
                <button
                  type="button"
                  className="wa-header-icon-btn wa-back-btn"
                  onClick={() => setActive(null)}
                  aria-label="Back to chats"
                >
                  ←
                </button>
                <span className="wa-avatar wa-header-avatar" aria-hidden="true">
                  {(active.partner_display_name || active.partner_username).slice(0, 2).toUpperCase()}
                </span>
                <div className="wa-header-text">
                  <strong>{active.partner_display_name}</strong>
                  <small>
                    @{active.partner_username} ·{" "}
                    {redisActive ? (
                      <span className="wa-live-tag">● Live</span>
                    ) : (
                      "Encrypted"
                    )}
                  </small>
                </div>
              </header>

              <div className="wa-messages-scroll">
                {messages.length === 0 ? (
                  <p className="approval-meta" style={{ textAlign: "center", marginTop: 24 }}>
                    Say hello to {active.partner_display_name}!
                  </p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`wa-bubble-row${m.is_mine ? " is-mine" : ""}${m.localStatus === "failed" ? " is-failed" : ""}`}
                    >
                      {m.localStatus === "failed" && (
                        <button
                          type="button"
                          className="wa-retry-btn"
                          onClick={() => handleRetry(m)}
                          title="Retry sending message"
                        >
                          ↻ Retry
                        </button>
                      )}
                      <div className={`wa-bubble${m.localStatus === "failed" ? " is-failed" : m.localStatus === "sending" ? " is-sending" : ""}`}>
                        {m.has_attachment && (
                          <button
                            type="button"
                            className="wa-att-chip"
                            onClick={() => void openAttachment(m)}
                          >
                            <span aria-hidden="true">
                              {m.attachment_mime?.startsWith("image/") ? "🖼️" : "📄"}
                            </span>
                            <span>{m.attachment_name || "View attachment"}</span>
                          </button>
                        )}
                        {m.text && <p>{m.text}</p>}
                        <small>
                          {m.localStatus === "failed"
                            ? "Failed to send"
                            : m.localStatus === "sending"
                              ? "Sending…"
                              : formatTime(m.created_at)}
                        </small>
                      </div>
                    </div>
                  ))
                )}
                <div ref={endRef} />
              </div>

              {pendingFile && (
                <div className="wa-pending-file">
                  <span>📎 {pendingFile.name}</span>
                  <button type="button" className="text-link" onClick={() => setPendingFile(null)}>Remove</button>
                </div>
              )}

              <form className="chat-composer wa-composer" data-ignore-unsaved="true" onSubmit={handleSend}>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,application/pdf,.txt,.csv"
                  hidden
                  onChange={(e) => void handlePickFile(e)}
                />
                <button
                  type="button"
                  className="secondary-button wa-attach-btn"
                  title="Attach image or PDF"
                  aria-label="Attach image or PDF"
                  onClick={() => fileRef.current?.click()}
                >
                  📎
                </button>
                <input
                  type="text"
                  placeholder="Type a message…"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button type="submit" className="primary-button wa-send-btn" disabled={!draft.trim() && !pendingFile}>
                  Send
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      {/* "+ New chat" Modal Popup */}
      {newChatOpen &&
        createPortal(
          <div className="ds-modal-backdrop" role="dialog" aria-modal="true" onClick={closeNewChat}>
            <div className="ds-modal" style={{ maxWidth: 430, width: "calc(100vw - 28px)" }} onClick={(e) => e.stopPropagation()}>
              <div className="ds-modal-header">
                <h2>Start a new chat</h2>
                <button className="icon-close-button" type="button" aria-label="Close" onClick={closeNewChat}>
                  ×
                </button>
              </div>
              <div className="ds-modal-body" style={{ display: "grid", gap: 12 }}>
                <form className="wa-verify-form" data-ignore-unsaved="true" onSubmit={(e) => void handleVerify(e)}>
                  <input
                    type="text"
                    placeholder="Enter Finubria @username"
                    value={newUsername}
                    onChange={(e) => {
                      setNewUsername(e.target.value);
                      if (lookup) setLookup(null);
                    }}
                    aria-label="Username to verify"
                    autoFocus
                  />
                  <button type="submit" className="primary-button" disabled={verifying || !newUsername.trim()}>
                    {verifying ? "Checking…" : "Verify"}
                  </button>
                </form>

                {lookup && (
                  <div className={`wa-lookup-card${lookup.found ? " is-ok" : " is-err"}`}>
                    <p style={{ margin: 0, fontSize: 13 }}>{lookup.detail}</p>
                    {lookup.found && (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 13, fontWeight: 700 }}>
                          {lookup.display_name} (@{lookup.username})
                        </span>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={startingChat}
                          onClick={() => void handleStartVerifiedChat()}
                        >
                          {startingChat ? "Opening…" : "Open chat"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="ds-modal-footer">
                <button type="button" className="secondary-button" onClick={closeNewChat}>
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <MediaPreviewModal media={previewMedia} onClose={() => setPreviewMedia(null)} />
    </>
  );
}
