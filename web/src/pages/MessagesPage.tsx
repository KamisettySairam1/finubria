import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useFeatureConfig } from "../app/FeatureConfigContext";
import { useSession } from "../app/SessionContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { MediaPreviewModal, type PreviewMediaItem } from "../components/ui/MediaPreviewModal";
import { apiRequest } from "../shared/api";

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

type Message = {
  id: string;
  display_id: string;
  sender_username: string;
  sender_display_id: string;
  is_mine: boolean;
  text: string;
  has_attachment?: boolean;
  attachment_name?: string;
  attachment_mime?: string;
  attachment_size?: number;
  created_at: string;
};

type LookupResult = {
  found: boolean;
  username?: string;
  display_name?: string;
  display_id?: string;
  avatar_url?: string;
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
  const { csrfToken } = useSession();
  const { getMeta } = useFeatureConfig();
  const meta = getMeta("messages");
  const { showAlert } = useCustomAlert();
  const [searchParams] = useSearchParams();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [active, setActive] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const [newUsername, setNewUsername] = useState(() => searchParams.get("to") || "");
  const [verifying, setVerifying] = useState(false);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [startingChat, setStartingChat] = useState(false);

  const [pendingFile, setPendingFile] = useState<{ name: string; mime: string; size: number; dataUrl: string } | null>(null);
  const [previewMedia, setPreviewMedia] = useState<PreviewMediaItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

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

  async function loadThreads(signal?: AbortSignal) {
    try {
      const list = await apiRequest<Thread[]>("/messaging/threads/", { signal });
      setThreads(list);
      const targetUser = (searchParams.get("to") || "").trim().toLowerCase();
      if (targetUser) {
        const match = list.find((t) => t.partner_username.toLowerCase() === targetUser);
        if (match) setActive(match);
      } else if (!active && list.length > 0 && window.innerWidth > 860) {
        setActive(list[0]);
      }
    } catch {
      // ignore transient error
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadThreads(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const fetchMsgs = () => {
      void apiRequest<Message[]>(`/messaging/threads/${active.id}/messages/`, {
        signal: controller.signal,
      }).then((list) => {
        setMessages(list);
        setThreads((curr) =>
          curr.map((t) => (t.id === active.id ? { ...t, unread_count: 0 } : t)),
        );
      }, () => {});
    };
    fetchMsgs();
    const timer = window.setInterval(fetchMsgs, 6_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [active?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, active?.id]);

  async function handleVerify(e?: FormEvent) {
    if (e) e.preventDefault();
    const clean = newUsername.trim().replace(/^@/, "");
    if (!clean) {
      showAlert("Enter a username to verify.", "warning");
      return;
    }
    setVerifying(true);
    setLookup(null);
    try {
      const res = await apiRequest<LookupResult>(`/messaging/lookup/?username=${encodeURIComponent(clean)}`);
      setLookup(res);
      if (res.found) {
        showAlert(res.detail, "success");
      } else {
        showAlert(res.detail, "warning");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not verify username.";
      setLookup({ found: false, detail: msg });
      showAlert(msg, "error");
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
        body: { recipient_username: lookup.username },
        csrfToken,
      });
      setThreads((curr) => (curr.some((t) => t.id === thread.id) ? curr : [thread, ...curr]));
      setActive(thread);
      setNewUsername("");
      setLookup(null);
      showAlert(`Chat opened with @${thread.partner_username}.`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not start chat.", "error");
    } finally {
      setStartingChat(false);
    }
  }

  async function handlePickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      showAlert("Max attachment size is 3 MB.", "warning");
      e.target.value = "";
      return;
    }
    try {
      const dataUrl = await readAsDataUrl(file);
      setPendingFile({ name: file.name, mime: file.type || "application/octet-stream", size: file.size, dataUrl });
    } catch {
      showAlert("Could not read selected file.", "error");
    }
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || (!draft.trim() && !pendingFile)) return;
    setSending(true);
    try {
      const body: Record<string, unknown> = { body: draft.trim() };
      if (pendingFile) {
        body.attachment_data = pendingFile.dataUrl;
        body.attachment_name = pendingFile.name;
        body.attachment_mime = pendingFile.mime;
        body.attachment_size = pendingFile.size;
      }
      const msg = await apiRequest<Message>(`/messaging/threads/${active.id}/messages/`, {
        method: "POST",
        body,
        csrfToken,
      });
      setMessages((curr) => [...curr, msg]);
      setThreads((curr) =>
        curr.map((t) =>
          t.id === active.id
            ? {
                ...t,
                last_message: {
                  preview: msg.text || `📎 ${msg.attachment_name || "Attachment"}`,
                  sender_username: msg.sender_username,
                  created_at: msg.created_at,
                },
              }
            : t,
        ),
      );
      setDraft("");
      setPendingFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not send message.", "error");
    } finally {
      setSending(false);
    }
  }

  async function openAttachment(msg: Message) {
    if (!active) return;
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
      </section>

      <div className={`wa-shell${active ? " has-active" : ""}`}>
        {/* Left: Chat list first, New chat + Verify below */}
        <aside className="panel wa-sidebar">
          <div className="wa-sidebar-head">
            <strong>Chats</strong>
            <span className="display-id-pill">{threads.length}</span>
          </div>

          <div className="wa-thread-list">
            {threads.length === 0 ? (
              <p className="approval-meta" style={{ padding: "12px 14px" }}>
                No conversations yet. Start a new chat below.
              </p>
            ) : (
              threads.map((t) => {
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

          <div className="wa-new-chat-box">
            <strong>New chat</strong>
            <form className="wa-verify-form" data-ignore-unsaved="true" onSubmit={(e) => void handleVerify(e)}>
              <input
                type="text"
                placeholder="Enter @username"
                value={newUsername}
                onChange={(e) => {
                  setNewUsername(e.target.value);
                  if (lookup) setLookup(null);
                }}
                aria-label="Username to chat with"
              />
              <button type="submit" className="secondary-button" disabled={verifying || !newUsername.trim()}>
                {verifying ? "Checking…" : "Verify"}
              </button>
            </form>
            {lookup && (
              <div className={`wa-lookup-card${lookup.found ? " is-ok" : " is-err"}`}>
                <p style={{ margin: 0, fontSize: 12.5 }}>{lookup.detail}</p>
                {lookup.found && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>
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
        </aside>

        {/* Right: Conversation pane */}
        <section className="panel wa-chat-pane">
          {!active ? (
            <div className="wa-empty">
              <h3>Select a chat or start a new one</h3>
              <p className="approval-meta">Verify any member's username on the left to open an encrypted chat.</p>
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
                  <small>@{active.partner_username} · Encrypted</small>
                </div>
              </header>

              <div className="wa-messages-scroll">
                {messages.length === 0 ? (
                  <p className="approval-meta" style={{ textAlign: "center", marginTop: 24 }}>
                    Say hello to {active.partner_display_name}!
                  </p>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={`wa-bubble-row${m.is_mine ? " is-mine" : ""}`}>
                      <div className="wa-bubble">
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
                        <small>{formatTime(m.created_at)}</small>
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

              <form className="chat-composer wa-composer" data-ignore-unsaved="true" onSubmit={(e) => void handleSend(e)}>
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
                <button type="submit" className="primary-button wa-send-btn" disabled={sending || (!draft.trim() && !pendingFile)}>
                  {sending ? "…" : "Send"}
                </button>
              </form>
            </>
          )}
        </section>
      </div>

      <MediaPreviewModal media={previewMedia} onClose={() => setPreviewMedia(null)} />
    </>
  );
}
