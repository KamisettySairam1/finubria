import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { DataTable } from "../components/ui/DataTable";
import { FormField } from "../components/ui/FormField";
import { FormPanel } from "../components/ui/FormPanel";
import { MediaPreviewModal, type PreviewMediaItem } from "../components/ui/MediaPreviewModal";
import { PageStatus } from "../components/ui/PageStatus";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { useFeatureConfig } from "../app/FeatureConfigContext";
import { useSession } from "../app/SessionContext";
import { createGroup, listGroups } from "../features/groups/api";
import { groupColumns } from "../features/groups/metadata";
import type { FinancialGroup, GroupInput } from "../features/groups/types";
import { apiRequest } from "../shared/api";

type GroupChatMessage = {
  id: string;
  group_id: string;
  sender_username: string;
  sender_display_name: string;
  sender_avatar_url: string;
  is_mine: boolean;
  text: string;
  has_attachment: boolean;
  attachment_name: string;
  attachment_mime: string;
  attachment_size: number;
  created_at: string;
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

export function GroupsPage() {
  const { csrfToken } = useSession();
  const { getMeta } = useFeatureConfig();
  const meta = getMeta("groups");
  const { showAlert } = useCustomAlert();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<"chat" | "manage">("chat");
  const [groups, setGroups] = useState<FinancialGroup[]>([]);
  const [activeGroup, setActiveGroup] = useState<FinancialGroup | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingFile, setPendingFile] = useState<{ name: string; mime: string; size: number; dataUrl: string } | null>(null);
  const [previewMedia, setPreviewMedia] = useState<PreviewMediaItem | null>(null);
  const [inviteUsername, setInviteUsername] = useState("");
  const [inviting, setInviting] = useState(false);
  const [showInvite, setShowInvite] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<GroupInput>({ name: "", purpose: "", settlement_due: null });

  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  async function load(signal?: AbortSignal) {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await listGroups(signal);
      setGroups(list);
      if (!activeGroup && list.length > 0 && window.innerWidth > 860) {
        setActiveGroup(list[0]);
      }
    } catch (requestError) {
      if (!signal?.aborted) {
        setLoadError(requestError instanceof Error ? requestError.message : "Groups could not be loaded.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-join group when visiting /groups?join=<token>
  useEffect(() => {
    const joinToken = searchParams.get("join");
    if (!joinToken) return;
    void apiRequest<{ group_id: string; group_name: string; detail: string }>(
      `/groups/join/${encodeURIComponent(joinToken)}/`,
      { method: "POST", csrfToken },
    ).then(
      async (res) => {
        showAlert(res.detail, "success");
        searchParams.delete("join");
        setSearchParams(searchParams, { replace: true });
        const list = await listGroups();
        setGroups(list);
        const joined = list.find((g) => g.id === res.group_id);
        if (joined) setActiveGroup(joined);
      },
      (err) => {
        showAlert(err instanceof Error ? err.message : "Could not join group via link.", "error");
        searchParams.delete("join");
        setSearchParams(searchParams, { replace: true });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCopyInviteLink() {
    if (!activeGroup) return;
    try {
      const res = await apiRequest<{ invite_path: string }>(`/groups/${activeGroup.id}/invite-link/`);
      const fullUrl = `${window.location.origin}${res.invite_path}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      }
      showAlert(`Invite link copied! Share it so anyone can join ${activeGroup.name}.`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not copy invite link.", "error");
    }
  }

  useEffect(() => {
    if (!activeGroup) return;
    const controller = new AbortController();
    const fetchMsgs = () => {
      void apiRequest<GroupChatMessage[]>(`/groups/${activeGroup.id}/messages/`, {
        signal: controller.signal,
      }).then(setMessages, () => {});
    };
    fetchMsgs();
    const timer = window.setInterval(fetchMsgs, 6_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activeGroup?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeGroup?.id]);

  async function submitGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const created = await createGroup({ ...form, settlement_due: form.settlement_due || null }, csrfToken);
      setGroups((curr) => [...curr, created].sort((a, b) => a.name.localeCompare(b.name)));
      setActiveGroup(created);
      setForm({ name: "", purpose: "", settlement_due: null });
      setShowForm(false);
      setTab("chat");
      showAlert("Group created! Invite friends by @username and start chatting.", "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Group could not be saved.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!activeGroup || !inviteUsername.trim()) return;
    setInviting(true);
    try {
      const res = await apiRequest<{ detail: string }>(`/groups/${activeGroup.id}/invite/`, {
        method: "POST",
        csrfToken,
        body: { username: inviteUsername.trim().replace(/^@/, "") },
      });
      setInviteUsername("");
      setShowInvite(false);
      showAlert(res.detail, "success");
      await load();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not invite member.", "error");
    } finally {
      setInviting(false);
    }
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
      setPendingFile({ name: file.name, mime: file.type || "application/octet-stream", size: file.size, dataUrl });
    } catch {
      showAlert("Could not read file.", "error");
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!activeGroup || (!draft.trim() && !pendingFile)) return;
    setSending(true);
    try {
      const body: Record<string, unknown> = { body: draft.trim() };
      if (pendingFile) {
        body.attachment_data = pendingFile.dataUrl;
        body.attachment_name = pendingFile.name;
        body.attachment_mime = pendingFile.mime;
        body.attachment_size = pendingFile.size;
      }
      const msg = await apiRequest<GroupChatMessage>(`/groups/${activeGroup.id}/messages/`, {
        method: "POST",
        csrfToken,
        body,
      });
      setMessages((curr) => [...curr, msg]);
      setDraft("");
      setPendingFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not send message.", "error");
    } finally {
      setSending(false);
    }
  }

  async function openAttachment(msg: GroupChatMessage) {
    if (!activeGroup) return;
    try {
      const res = await apiRequest<{ name: string; mime: string; data_url: string }>(
        `/groups/${activeGroup.id}/messages/${msg.id}/attachment/`,
      );
      setPreviewMedia({ name: res.name, mime: res.mime, dataUrl: res.data_url });
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not preview file.", "error");
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">{String(meta.eyebrow || "GROUPS")}</p>
          <h1>{String(meta.title || "Groups")}</h1>
          <p className="welcome-copy">
            WhatsApp-style group chats to discuss investments, share photos or PDFs, and invite unlimited friends.
          </p>
        </div>
        <div className="page-heading-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setTab((curr) => (curr === "chat" ? "manage" : "chat"))}
          >
            {tab === "chat" ? "Group summary" : "Group chat"}
          </button>
          <button type="button" className="primary-button" onClick={() => setShowForm((v) => !v)}>
            + New group
          </button>
        </div>
      </section>

      {showForm && (
        <FormPanel
          title="Create a new group"
          description="Create a chat room for family, flatmates, or investment partners."
          submitLabel={submitting ? "Creating…" : "Create group"}
          submitting={submitting || !form.name.trim()}
          onSubmit={(e) => void submitGroup(e)}
          onCancel={() => setShowForm(false)}
        >
          <FormField
            id="group-name"
            label="Group name"
            placeholder="e.g. Investment Club, Family Savings"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <FormField
            id="group-purpose"
            label="Purpose / Description"
            placeholder="What are you discussing or pooling for?"
            value={form.purpose}
            onChange={(e) => setForm({ ...form, purpose: e.target.value })}
          />
        </FormPanel>
      )}

      <PageStatus loading={false} error={loadError} onRetry={() => void load()} />

      {tab === "manage" ? (
        <section className="panel" style={{ padding: 16 }}>
          <DataTable
            columns={groupColumns}
            rows={groups}
            getRowKey={(g) => g.id}
            emptyTitle="No groups yet"
            emptyDescription="Create a group above to start chatting and tracking shared goals."
          />
        </section>
      ) : (
        <div className={`wa-shell${activeGroup ? " has-active" : ""}`}>
          <aside className="panel wa-sidebar">
            <div className="wa-sidebar-head">
              <strong>Your groups</strong>
              <span className="display-id-pill">{groups.length}</span>
            </div>
            <div className="wa-thread-list">
              {loading && groups.length === 0 ? (
                <p className="approval-meta" style={{ padding: "12px 14px" }}>Loading groups…</p>
              ) : groups.length === 0 ? (
                <p className="approval-meta" style={{ padding: "12px 14px" }}>
                  No groups yet. Click "+ New group" to create one.
                </p>
              ) : (
                groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`wa-thread-row${activeGroup?.id === g.id ? " active" : ""}`}
                    onClick={() => setActiveGroup(g)}
                  >
                    <span className="wa-avatar is-group" aria-hidden="true">
                      {g.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="wa-thread-meta">
                      <div className="wa-thread-top">
                        <strong>{g.name}</strong>
                        <small>{g.member_count} members</small>
                      </div>
                      <div className="wa-thread-sub">
                        <span>{g.purpose || "Group chat & investments"}</span>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </aside>

          <section className="panel wa-chat-pane">
            {!activeGroup ? (
              <div className="wa-empty">
                <h3>Select a group to open chat</h3>
                <p className="approval-meta">Share investment ideas, documents, photos, and invite any number of friends.</p>
              </div>
            ) : (
              <>
                <div className="wa-chat-header">
                  <button
                    type="button"
                    className="secondary-button wa-back-btn"
                    onClick={() => setActiveGroup(null)}
                    aria-label="Back to groups"
                  >
                    ←
                  </button>
                  <span className="wa-avatar is-group" aria-hidden="true">
                    {activeGroup.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong>{activeGroup.name}</strong>
                    <small>{activeGroup.member_count} member{activeGroup.member_count === 1 ? "" : "s"} · {activeGroup.purpose || "Encrypted group chat"}</small>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void handleCopyInviteLink()}
                    >
                      🔗 Share link
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setShowInvite((v) => !v)}
                    >
                      + Invite
                    </button>
                  </div>
                </div>

                {showInvite && (
                  <form className="wa-invite-bar" data-ignore-unsaved="true" onSubmit={(e) => void handleInvite(e)}>
                    <input
                      type="text"
                      placeholder="Friend's Finubria @username"
                      value={inviteUsername}
                      onChange={(e) => setInviteUsername(e.target.value)}
                      required
                    />
                    <button type="submit" className="primary-button" disabled={inviting || !inviteUsername.trim()}>
                      {inviting ? "Adding…" : "Add to group"}
                    </button>
                  </form>
                )}

                <div className="wa-messages-scroll">
                  {messages.length === 0 ? (
                    <p className="approval-meta" style={{ textAlign: "center", marginTop: 24 }}>
                      Start the conversation in {activeGroup.name}!
                    </p>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className={`wa-bubble-row${m.is_mine ? " is-mine" : ""}`}>
                        <div className="wa-bubble">
                          {!m.is_mine && (
                            <span className="wa-sender-name">{m.sender_display_name} (@{m.sender_username})</span>
                          )}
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
                    placeholder="Message group…"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <button type="submit" className="primary-button" disabled={sending || (!draft.trim() && !pendingFile)}>
                    {sending ? "…" : "Send"}
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}

      <MediaPreviewModal media={previewMedia} onClose={() => setPreviewMedia(null)} />
    </>
  );
}
