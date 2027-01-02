import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { FormField } from "../components/ui/FormField";
import { FormPanel } from "../components/ui/FormPanel";
import { MediaPreviewModal, type PreviewMediaItem } from "../components/ui/MediaPreviewModal";
import { PageStatus } from "../components/ui/PageStatus";
import { useConfirmDialog } from "../components/ui/ConfirmDialogService";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { useModalScrollLock } from "../components/ui/useModalScrollLock";
import { useFeatureConfig } from "../app/FeatureConfigContext";
import { useSession } from "../app/SessionContext";
import { createGroup, listGroups } from "../features/groups/api";
import type { FinancialGroup, GroupInput } from "../features/groups/types";
import { apiRequest } from "../shared/api";
import { getSwr, setSwr } from "../shared/swrCache";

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
  localStatus?: "sending" | "failed";
  retryPayload?: { text: string; file: { name: string; mime: string; size: number; dataUrl: string } | null };
};

type GroupMemberDetail = {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  role: string;
  is_owner: boolean;
  is_me: boolean;
  joined_at: string | null;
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
  const { csrfToken, user } = useSession();
  const { getMeta } = useFeatureConfig();
  const meta = getMeta("groups");
  const { showAlert } = useCustomAlert();
  const { confirm } = useConfirmDialog();
  const [searchParams, setSearchParams] = useSearchParams();

  const [groups, setGroups] = useState<FinancialGroup[]>(() => getSwr<FinancialGroup[]>("groups") ?? []);
  const [activeGroup, setActiveGroup] = useState<FinancialGroup | null>(null);
  const [loading, setLoading] = useState(() => !getSwr<FinancialGroup[]>("groups"));
  const [loadError, setLoadError] = useState<string | null>(null);

  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [pendingFile, setPendingFile] = useState<{ name: string; mime: string; size: number; dataUrl: string } | null>(null);
  const [previewMedia, setPreviewMedia] = useState<PreviewMediaItem | null>(null);

  // Group Info & Members modal state
  const [membersOpen, setMembersOpen] = useState(false);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersList, setMembersList] = useState<GroupMemberDetail[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [inviteUsername, setInviteUsername] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<GroupInput>({ name: "", purpose: "", settlement_due: null });

  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const closeMembersModal = useCallback(() => setMembersOpen(false), []);
  useModalScrollLock(membersOpen, closeMembersModal);

  // Hide floating Calculator & AI FABs on mobile while inside active chat so Send/Attach are never overlapped
  useEffect(() => {
    if (activeGroup) {
      document.body.classList.add("in-chat-view");
    } else {
      document.body.classList.remove("in-chat-view");
    }
    return () => {
      document.body.classList.remove("in-chat-view");
    };
  }, [activeGroup]);

  async function load(signal?: AbortSignal) {
    const hasCache = Boolean(getSwr<FinancialGroup[]>("groups"));
    if (!hasCache) setLoading(true);
    setLoadError(null);
    try {
      const list = await listGroups(signal);
      setGroups(list);
      setSwr("groups", list);
      setActiveGroup((curr) => {
        if (curr) {
          const updated = list.find((g) => g.id === curr.id);
          return updated ?? null;
        }
        return list.length > 0 && window.innerWidth > 860 ? list[0] : null;
      });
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

  useEffect(() => {
    if (!activeGroup) return;
    const controller = new AbortController();
    const fetchMsgs = () => {
      void apiRequest<GroupChatMessage[]>(`/groups/${activeGroup.id}/messages/`, {
        signal: controller.signal,
      }).then((serverMsgs) => {
        setMessages((curr) => {
          const localOnly = curr.filter((m) => m.localStatus === "sending" || m.localStatus === "failed");
          return [...serverMsgs, ...localOnly];
        });
      }, () => {});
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

  function syncMemberCountLocal(groupId: string, count: number) {
    setGroups((curr) =>
      curr.map((g) => (g.id === groupId ? { ...g, member_count: count } : g)),
    );
    setActiveGroup((curr) =>
      curr && curr.id === groupId ? { ...curr, member_count: count } : curr,
    );
  }

  async function openGroupInfo(group: FinancialGroup) {
    setMembersOpen(true);
    setMembersLoading(true);
    setInviteError(null);
    try {
      const res = await apiRequest<{
        member_count: number;
        is_current_user_owner: boolean;
        members: GroupMemberDetail[];
      }>(`/groups/${group.id}/members/`);
      setMembersList(res.members || []);
      setIsOwner(Boolean(res.is_current_user_owner));
      syncMemberCountLocal(group.id, res.member_count);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not load group members.", "error");
    } finally {
      setMembersLoading(false);
    }
  }

  async function handleCopyInviteLink() {
    if (!activeGroup) return;
    try {
      const res = await apiRequest<{ invite_path: string }>(`/groups/${activeGroup.id}/invite-link/`);
      const fullUrl = `${window.location.origin}${res.invite_path}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      }
      showAlert(`Invite link copied! Share it to join ${activeGroup.name}.`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not copy invite link.", "error");
    }
  }

  async function submitGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const created = await createGroup({ ...form, settlement_due: form.settlement_due || null }, csrfToken);
      setGroups((curr) => [...curr, created].sort((a, b) => a.name.localeCompare(b.name)));
      setActiveGroup(created);
      setForm({ name: "", purpose: "", settlement_due: null });
      setShowForm(false);
      showAlert("Group created! Invite friends and start chatting.", "success");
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
    setInviteError(null);
    try {
      const res = await apiRequest<{ detail: string; member_count?: number }>(
        `/groups/${activeGroup.id}/invite/`,
        {
          method: "POST",
          csrfToken,
          body: { username: inviteUsername.trim().replace(/^@/, "") },
        },
      );
      setInviteUsername("");
      if (typeof res.member_count === "number") {
        syncMemberCountLocal(activeGroup.id, res.member_count);
      }
      showAlert(res.detail, "success");
      await openGroupInfo(activeGroup);
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : "User does not exist or is inactive on Finubria.",
      );
    } finally {
      setInviting(false);
    }
  }

  async function handleRemoveMember(member: GroupMemberDetail) {
    if (!activeGroup) return;
    const ok = await confirm({
      title: member.is_me ? `Leave ${activeGroup.name}?` : `Remove @${member.username}?`,
      message: member.is_me
        ? "You will stop receiving messages from this group until someone invites you again."
        : `${member.display_name} (@${member.username}) will be removed from this group.`,
      confirmLabel: member.is_me ? "Leave group" : "Remove",
      cancelLabel: "Cancel",
    });
    if (!ok) return;

    setRemovingId(member.id);
    try {
      const res = await apiRequest<{ left_group: boolean; member_count: number; detail: string }>(
        `/groups/${activeGroup.id}/members/${member.id}/`,
        { method: "DELETE", csrfToken },
      );
      showAlert(res.detail, "success");
      if (res.left_group) {
        setMembersOpen(false);
        setGroups((curr) => curr.filter((g) => g.id !== activeGroup.id));
        setActiveGroup(null);
      } else {
        setMembersList((curr) => curr.filter((m) => m.id !== member.id));
        syncMemberCountLocal(activeGroup.id, res.member_count);
      }
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not update members.", "error");
    } finally {
      setRemovingId(null);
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

  async function dispatchGroupSend(
    groupId: string,
    tempId: string,
    text: string,
    file: { name: string; mime: string; size: number; dataUrl: string } | null,
  ) {
    try {
      const body: Record<string, unknown> = { body: text };
      if (file) {
        body.attachment_data = file.dataUrl;
        body.attachment_name = file.name;
        body.attachment_mime = file.mime;
        body.attachment_size = file.size;
      }
      const msg = await apiRequest<GroupChatMessage>(`/groups/${groupId}/messages/`, {
        method: "POST",
        csrfToken,
        body,
      });
      setMessages((curr) => curr.map((m) => (m.id === tempId ? msg : m)));
    } catch {
      setMessages((curr) =>
        curr.map((m) => (m.id === tempId ? { ...m, localStatus: "failed" } : m)),
      );
    }
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!activeGroup) return;
    const text = draft.trim();
    const file = pendingFile;
    if (!text && !file) return;

    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: GroupChatMessage = {
      id: tempId,
      group_id: activeGroup.id,
      sender_username: user?.username || "me",
      sender_display_name: user?.display_name || "You",
      sender_avatar_url: user?.avatar_url || "",
      is_mine: true,
      text,
      has_attachment: Boolean(file),
      attachment_name: file?.name || "",
      attachment_mime: file?.mime || "",
      attachment_size: file?.size || 0,
      created_at: new Date().toISOString(),
      localStatus: "sending",
      retryPayload: { text, file },
    };

    setMessages((curr) => [...curr, optimistic]);
    setDraft("");
    setPendingFile(null);
    if (fileRef.current) fileRef.current.value = "";
    void dispatchGroupSend(activeGroup.id, tempId, text, file);
  }

  function handleRetryGroupMsg(msg: GroupChatMessage) {
    if (!activeGroup || !msg.retryPayload) return;
    setMessages((curr) =>
      curr.map((m) => (m.id === msg.id ? { ...m, localStatus: "sending" } : m)),
    );
    void dispatchGroupSend(activeGroup.id, msg.id, msg.retryPayload.text, msg.retryPayload.file);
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
      <section className={`page-heading wa-page-head${activeGroup ? " is-mobile-hidden" : ""}`}>
        <div>
          <p className="eyebrow">{String(meta.eyebrow || "GROUPS")}</p>
          <h1>{String(meta.title || "Groups")}</h1>
          <p className="welcome-copy">
            Private group chats to discuss investments, share photos or PDFs, and invite friends by username or link.
          </p>
        </div>
        <div className="page-heading-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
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
                      <small>{g.member_count} {g.member_count === 1 ? "member" : "members"}</small>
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
              <p className="approval-meta">Share investment ideas, documents, photos, and invite friends.</p>
            </div>
          ) : (
            <>
              <header className="wa-chat-header">
                <button
                  type="button"
                  className="wa-header-icon-btn wa-back-btn"
                  onClick={() => setActiveGroup(null)}
                  aria-label="Back to groups"
                >
                  ←
                </button>
                <button
                  type="button"
                  className="wa-header-info-btn"
                  onClick={() => void openGroupInfo(activeGroup)}
                  aria-label={`View members and info for ${activeGroup.name}`}
                >
                  <span className="wa-avatar is-group wa-header-avatar" aria-hidden="true">
                    {activeGroup.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="wa-header-text">
                    <strong>{activeGroup.name}</strong>
                    <small>
                      {activeGroup.member_count} {activeGroup.member_count === 1 ? "member" : "members"} · Tap for members
                    </small>
                  </div>
                </button>
                <div className="wa-header-actions">
                  <button
                    type="button"
                    className="wa-header-icon-btn"
                    title="Copy invite link"
                    aria-label="Copy invite link"
                    onClick={() => void handleCopyInviteLink()}
                  >
                    🔗
                  </button>
                  <button
                    type="button"
                    className="wa-header-icon-btn"
                    title="Members & Invite"
                    aria-label="View members and invite"
                    onClick={() => void openGroupInfo(activeGroup)}
                  >
                    👥
                  </button>
                </div>
              </header>

              <div className="wa-messages-scroll">
                {messages.length === 0 ? (
                  <p className="approval-meta" style={{ textAlign: "center", marginTop: 28 }}>
                    Start the conversation in <strong>{activeGroup.name}</strong>!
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
                          onClick={() => handleRetryGroupMsg(m)}
                          title="Retry sending message"
                        >
                          ↻ Retry
                        </button>
                      )}
                      <div className={`wa-bubble${m.localStatus === "failed" ? " is-failed" : m.localStatus === "sending" ? " is-sending" : ""}`}>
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

      {/* Group Info & Members Modal (view members, invite, share link, remove member / leave) */}
      {membersOpen &&
        activeGroup &&
        createPortal(
          <div className="ds-modal-backdrop" role="dialog" aria-modal="true" onClick={closeMembersModal}>
            <div className="ds-modal grp-members-modal" onClick={(e) => e.stopPropagation()}>
              <div className="ds-modal-header">
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ margin: 0 }}>{activeGroup.name}</h2>
                  <p style={{ margin: "2px 0 0", fontSize: 12.5, opacity: 0.78 }}>
                    {activeGroup.purpose || "Private group chat"} · {activeGroup.member_count} {activeGroup.member_count === 1 ? "member" : "members"}
                  </p>
                </div>
                <button className="icon-close-button" type="button" aria-label="Close" onClick={closeMembersModal}>
                  ×
                </button>
              </div>

              <div className="ds-modal-body" style={{ display: "grid", gap: 14 }}>
                <form className="grp-invite-form" data-ignore-unsaved="true" onSubmit={(e) => void handleInvite(e)}>
                  <input
                    type="text"
                    placeholder="Add member by @username"
                    value={inviteUsername}
                    onChange={(e) => {
                      setInviteUsername(e.target.value);
                      if (inviteError) setInviteError(null);
                    }}
                  />
                  <button type="submit" className="primary-button" disabled={inviting || !inviteUsername.trim()}>
                    {inviting ? "Adding…" : "Add"}
                  </button>
                </form>
                {inviteError && <div className="inline-alert" role="alert">{inviteError}</div>}

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>Members ({membersList.length || activeGroup.member_count})</strong>
                  <button type="button" className="secondary-button" style={{ minHeight: 32, padding: "0 12px", fontSize: 12 }} onClick={() => void handleCopyInviteLink()}>
                    🔗 Share invite link
                  </button>
                </div>

                {membersLoading ? (
                  <p className="approval-meta">Loading members…</p>
                ) : (
                  <div className="grp-member-list">
                    {membersList.map((m) => (
                      <div className="grp-member-row" key={m.id}>
                        <span className="wa-avatar is-group" style={{ width: 34, height: 34, fontSize: 12 }} aria-hidden="true">
                          {m.display_name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="grp-member-meta">
                          <strong>
                            {m.display_name}
                            {m.is_me ? " (You)" : ""}
                          </strong>
                          <small>@{m.username}</small>
                        </div>
                        {m.is_owner ? (
                          <span className="display-id-pill">Admin</span>
                        ) : isOwner || m.is_me ? (
                          <button
                            type="button"
                            className="row-action-button delete"
                            disabled={removingId === m.id}
                            onClick={() => void handleRemoveMember(m)}
                          >
                            {removingId === m.id ? "…" : m.is_me ? "Leave" : "Remove"}
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="ds-modal-footer">
                <button type="button" className="secondary-button" onClick={closeMembersModal}>
                  Done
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
