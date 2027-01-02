import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../app/SessionContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { MoneyField } from "../components/ui/FormField";
import { useModalScrollLock } from "../components/ui/useModalScrollLock";
import { apiRequest } from "../shared/api";
import { formatMoney } from "../shared/formatters";
import { getSwr, setSwr } from "../shared/swrCache";

type SplitMember = { id: string; display_name: string; username: string | null };
type SplitBalance = { member_id: string; display_name: string; username: string | null; net_balance: string };
type SplitSettlement = { from_member_id: string; from_name: string; to_member_id: string; to_name: string; amount: string };
type SplitExpense = {
  id: string;
  description: string;
  amount: string;
  split_type: "equal" | "exact";
  is_settlement: boolean;
  paid_by_id: string;
  paid_by_name: string;
  expense_date: string;
  shares: { member_id: string; display_name: string; owed_amount: string }[];
};
type SplitGroup = {
  id: string;
  name: string;
  description: string;
  currency: string;
  total_spend: string;
  member_count: number;
  members: SplitMember[];
  balances: SplitBalance[];
  settlements: SplitSettlement[];
  expenses: SplitExpense[];
};

export function SplitPage() {
  const { csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const [searchParams, setSearchParams] = useSearchParams();
  const [groups, setGroups] = useState<SplitGroup[]>(() => getSwr<SplitGroup[]>("splits") ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => getSwr<SplitGroup[]>("splits")?.[0]?.id ?? null,
  );
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(() => !getSwr<SplitGroup[]>("splits"));

  // Clean popup modals (list stays separate at the back)
  const [createOpen, setCreateOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);

  const [newName, setNewName] = useState("");
  const [newMembers, setNewMembers] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [addMemberName, setAddMemberName] = useState("");
  const [addingMember, setAddingMember] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [paidById, setPaidById] = useState("");
  const [splitType, setSplitType] = useState<"equal" | "exact">("equal");
  const [exactShares, setExactShares] = useState<Record<string, string>>({});
  const [savingExp, setSavingExp] = useState(false);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);

  const closeModals = useCallback(() => {
    setCreateOpen(false);
    setAddMemberOpen(false);
    setAddExpenseOpen(false);
  }, []);
  useModalScrollLock(createOpen || addMemberOpen || addExpenseOpen, closeModals);

  const selected = groups.find((g) => g.id === selectedId) ?? groups[0] ?? null;
  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, search]);

  const load = useCallback(async () => {
    const hasCache = Boolean(getSwr<SplitGroup[]>("splits"));
    if (!hasCache) setLoading(true);
    try {
      const data = await apiRequest<SplitGroup[]>("/splits/");
      setGroups(data);
      setSwr("splits", data);
      setSelectedId((curr) => (curr && data.some((g) => g.id === curr) ? curr : data[0]?.id ?? null));
    } catch (err) {
      if (!hasCache) {
        showAlert(err instanceof Error ? err.message : "Could not load split groups.", "error");
      }
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    void load();
  }, [load]);

  function replaceGroup(updated: SplitGroup) {
    setGroups((curr) => {
      const exists = curr.some((g) => g.id === updated.id);
      return exists ? curr.map((g) => (g.id === updated.id ? updated : g)) : [updated, ...curr];
    });
    setSelectedId(updated.id);
  }

  // Auto-join split group when visiting /split?join=<token>
  useEffect(() => {
    const joinToken = searchParams.get("join");
    if (!joinToken) return;
    void apiRequest<SplitGroup & { detail?: string }>(
      `/splits/join/${encodeURIComponent(joinToken)}/`,
      { method: "POST", csrfToken },
    ).then(
      (joined) => {
        replaceGroup(joined);
        showAlert(joined.detail || `Joined ${joined.name}!`, "success");
        searchParams.delete("join");
        setSearchParams(searchParams, { replace: true });
      },
      (err) => {
        showAlert(err instanceof Error ? err.message : "Could not join split group.", "error");
        searchParams.delete("join");
        setSearchParams(searchParams, { replace: true });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selected?.members.length && !selected.members.some((m) => m.id === paidById)) {
      setPaidById(selected.members[0].id);
    }
  }, [selected, paidById]);

  async function handleCopySplitLink() {
    if (!selected) return;
    try {
      const res = await apiRequest<{ invite_path: string }>(`/splits/${selected.id}/invite-link/`);
      const fullUrl = `${window.location.origin}${res.invite_path}`;
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      }
      showAlert(`Split invite link copied! Share it so friends can join ${selected.name}.`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not copy invite link.", "error");
    }
  }

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const members = newMembers
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await apiRequest<SplitGroup>("/splits/", {
        method: "POST",
        csrfToken,
        body: { name: newName.trim(), members },
      });
      replaceGroup(created);
      setNewName("");
      setNewMembers("");
      setCreateOpen(false);
      showAlert(`Split group "${created.name}" created!`, "success");
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create split group.");
    } finally {
      setCreating(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!selected || !addMemberName.trim()) return;
    setAddingMember(true);
    setMemberError(null);
    try {
      const updated = await apiRequest<SplitGroup>(`/splits/${selected.id}/members/`, {
        method: "POST",
        csrfToken,
        body: { username: addMemberName.trim().replace(/^@/, "") },
      });
      replaceGroup(updated);
      setAddMemberName("");
      setAddMemberOpen(false);
      showAlert("Member verified and added to split group.", "success");
    } catch (err) {
      setMemberError(
        err instanceof Error ? err.message : "User does not exist or is inactive on Finubria.",
      );
    } finally {
      setAddingMember(false);
    }
  }

  async function handleAddExpense(e: FormEvent) {
    e.preventDefault();
    if (!selected || !expDesc.trim() || !expAmount || !paidById) return;
    setSavingExp(true);
    try {
      const body: Record<string, unknown> = {
        description: expDesc.trim(),
        amount: expAmount,
        paid_by_id: paidById,
        split_type: splitType,
        // Equal split explicitly includes EVERY member in the group (including the person adding/paying)
        participant_ids: splitType === "equal" ? selected.members.map((m) => m.id) : undefined,
      };
      if (splitType === "exact") {
        body.shares = selected.members.map((m) => ({
          member_id: m.id,
          owed_amount: exactShares[m.id] || "0",
        }));
      }
      const updated = await apiRequest<SplitGroup>(`/splits/${selected.id}/expenses/`, {
        method: "POST",
        csrfToken,
        body,
      });
      replaceGroup(updated);
      setExpDesc("");
      setExpAmount("");
      setExactShares({});
      setAddExpenseOpen(false);
      showAlert("Expense split equally across all members and balances updated!", "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not add expense.", "error");
    } finally {
      setSavingExp(false);
    }
  }

  async function handleSettle(s: SplitSettlement) {
    if (!selected) return;
    const key = `${s.from_member_id}-${s.to_member_id}`;
    setSettlingKey(key);
    try {
      const updated = await apiRequest<SplitGroup>(`/splits/${selected.id}/settle/`, {
        method: "POST",
        csrfToken,
        body: {
          from_member_id: s.from_member_id,
          to_member_id: s.to_member_id,
          amount: s.amount,
        },
      });
      replaceGroup(updated);
      showAlert(`Settled ${formatMoney(s.amount)} between ${s.from_name} and ${s.to_name}.`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not record settlement.", "error");
    } finally {
      setSettlingKey(null);
    }
  }

  const parsedExpAmt = Number(expAmount) || 0;
  const totalParticipants = selected?.members.length ?? 0;
  const equalSharePreview =
    splitType === "equal" && parsedExpAmt > 0 && totalParticipants > 0
      ? parsedExpAmt / totalParticipants
      : 0;

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">SHARED EXPENSES</p>
          <h1>Split</h1>
          <p className="welcome-copy">
            Split trips, rent, or bills equally (including you) or by exact amounts — see who owes whom and settle up cleanly.
          </p>
        </div>
        <div className="page-heading-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="search"
            placeholder="Search groups…"
            aria-label="Search split groups"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              height: 36,
              padding: "0 12px",
              borderRadius: 9,
              border: "1px solid var(--border-subtle, #cdd8e6)",
              background: "var(--surface-1, #fff)",
              color: "inherit",
              fontSize: 13,
              minWidth: 160,
            }}
          />
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
          >
            + New split group
          </button>
        </div>
      </section>

      <div className="split-layout">
        <aside className="panel split-sidebar">
          <div className="wa-sidebar-head" style={{ marginBottom: 8 }}>
            <strong>Your split groups</strong>
            <span className="display-id-pill">{filteredGroups.length}</span>
          </div>
          <div className="split-group-list">
            {loading && groups.length === 0 ? (
              <p className="approval-meta">Loading split groups…</p>
            ) : filteredGroups.length === 0 ? (
              <p className="approval-meta">
                {search ? "No matching split groups." : "No split groups yet. Click + New split group above."}
              </p>
            ) : (
              filteredGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`split-group-item${selected?.id === g.id ? " active" : ""}`}
                  onClick={() => setSelectedId(g.id)}
                >
                  <strong>{g.name}</strong>
                  <span>{g.member_count} people · {formatMoney(g.total_spend)}</span>
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="split-main">
          {!selected ? (
            <div className="panel" style={{ padding: 28, textAlign: "center" }}>
              <h2>Create a group to start splitting</h2>
              <p className="approval-meta">Click <strong>+ New split group</strong> at the top to add friends by Finubria @username or share an invite link.</p>
            </div>
          ) : (
            <>
              <div className="panel split-head-card">
                <div>
                  <h2>{selected.name}</h2>
                  <p className="approval-meta">
                    Total spend: <strong>{formatMoney(selected.total_spend)}</strong> · {selected.member_count} member{selected.member_count === 1 ? "" : "s"}
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => {
                      setMemberError(null);
                      setAddMemberName("");
                      setAddMemberOpen(true);
                    }}
                  >
                    + Add person
                  </button>
                  <button type="button" className="secondary-button" onClick={() => void handleCopySplitLink()}>
                    🔗 Share link
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setAddExpenseOpen(true)}
                  >
                    + Add expense
                  </button>
                </div>
              </div>

              <div className="split-cards-2col">
                <div className="panel" style={{ padding: 16 }}>
                  <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>Balances</h3>
                  <div className="split-balance-list">
                    {selected.balances.map((b) => {
                      const val = Number(b.net_balance);
                      return (
                        <div className="split-balance-row" key={b.member_id}>
                          <span>{b.display_name}{b.username ? ` (@${b.username})` : ""}</span>
                          <strong className={val > 0.01 ? "amount-safe" : val < -0.01 ? "amount-danger" : ""}>
                            {val > 0.01
                              ? `gets ${formatMoney(b.net_balance)}`
                              : val < -0.01
                                ? `owes ${formatMoney(String(Math.abs(val)))}`
                                : "settled"}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="panel" style={{ padding: 16 }}>
                  <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>Suggested settlements</h3>
                  {selected.settlements.length === 0 ? (
                    <p className="approval-meta">All settled up! Nobody owes anything right now.</p>
                  ) : (
                    <div className="split-balance-list">
                      {selected.settlements.map((s) => {
                        const key = `${s.from_member_id}-${s.to_member_id}`;
                        return (
                          <div className="split-settle-row" key={key}>
                            <span>
                              <strong>{s.from_name}</strong> owes <strong>{s.to_name}</strong>{" "}
                              <strong className="amount-danger">{formatMoney(s.amount)}</strong>
                            </span>
                            <button
                              type="button"
                              className="primary-button"
                              disabled={settlingKey === key}
                              onClick={() => void handleSettle(s)}
                            >
                              {settlingKey === key ? "Settling…" : "Settle up"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="panel" style={{ padding: 16 }}>
                <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>Activity</h3>
                {selected.expenses.length === 0 ? (
                  <p className="approval-meta">No expenses recorded yet. Click <strong>+ Add expense</strong> above.</p>
                ) : (
                  <div className="split-expense-list">
                    {selected.expenses.map((exp) => (
                      <div className={`split-expense-row${exp.is_settlement ? " is-settlement" : ""}`} key={exp.id}>
                        <div>
                          <strong>{exp.description}</strong>
                          <small>
                            {exp.expense_date} ·{" "}
                            {exp.is_settlement
                              ? "Settlement"
                              : `Paid by ${exp.paid_by_name} · ${exp.split_type === "equal" ? `Equal (${exp.shares.length} people)` : "Exact"}`}
                          </small>
                        </div>
                        <strong className={exp.is_settlement ? "amount-safe" : ""}>{formatMoney(exp.amount)}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal 1: Create new split group */}
      {createOpen &&
        createPortal(
          <div className="ds-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setCreateOpen(false)}>
            <div className="ds-modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
              <div className="ds-modal-header">
                <h2>New split group</h2>
                <button className="icon-close-button" type="button" aria-label="Close" onClick={() => setCreateOpen(false)}>×</button>
              </div>
              <form className="ds-modal-form" data-ignore-unsaved="true" onSubmit={(e) => void handleCreateGroup(e)}>
                <div className="ds-modal-body" style={{ display: "grid", gap: 12 }}>
                  <label className="form-field">
                    <span>Group name</span>
                    <input
                      type="text"
                      placeholder="e.g. Goa Trip, Flat 402"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Active Finubria @usernames (optional, comma separated)</span>
                    <input
                      type="text"
                      placeholder="e.g. ravi_k, priya_m"
                      value={newMembers}
                      onChange={(e) => {
                        setNewMembers(e.target.value);
                        if (createError) setCreateError(null);
                      }}
                    />
                    <small style={{ opacity: 0.72 }}>
                      Only verified Finubria accounts are added. You can also share an invite link right after creation.
                    </small>
                  </label>
                  {createError && <div className="inline-alert" role="alert">{createError}</div>}
                </div>
                <div className="ds-modal-footer">
                  <button type="button" className="secondary-button" onClick={() => setCreateOpen(false)}>Cancel</button>
                  <button type="submit" className="primary-button" disabled={creating || !newName.trim()}>
                    {creating ? "Creating…" : "Create group"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Modal 2: Add verified person */}
      {addMemberOpen &&
        selected &&
        createPortal(
          <div className="ds-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setAddMemberOpen(false)}>
            <div className="ds-modal" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
              <div className="ds-modal-header">
                <h2>Add person to {selected.name}</h2>
                <button className="icon-close-button" type="button" aria-label="Close" onClick={() => setAddMemberOpen(false)}>×</button>
              </div>
              <form className="ds-modal-form" data-ignore-unsaved="true" onSubmit={(e) => void handleAddMember(e)}>
                <div className="ds-modal-body" style={{ display: "grid", gap: 12 }}>
                  <label className="form-field">
                    <span>Finubria @username</span>
                    <input
                      type="text"
                      placeholder="e.g. ravi_k"
                      value={addMemberName}
                      onChange={(e) => {
                        setAddMemberName(e.target.value);
                        if (memberError) setMemberError(null);
                      }}
                      required
                    />
                    <small style={{ opacity: 0.72 }}>
                      We verify this username exists and is active before adding them.
                    </small>
                  </label>
                  {memberError && <div className="inline-alert" role="alert">{memberError}</div>}
                </div>
                <div className="ds-modal-footer">
                  <button type="button" className="secondary-button" onClick={() => setAddMemberOpen(false)}>Cancel</button>
                  <button type="submit" className="primary-button" disabled={addingMember || !addMemberName.trim()}>
                    {addingMember ? "Verifying…" : "Verify & add"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Modal 3: Add shared expense (equal split includes all members including creator) */}
      {addExpenseOpen &&
        selected &&
        createPortal(
          <div className="ds-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setAddExpenseOpen(false)}>
            <div className="ds-modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
              <div className="ds-modal-header">
                <h2>Add shared expense</h2>
                <button className="icon-close-button" type="button" aria-label="Close" onClick={() => setAddExpenseOpen(false)}>×</button>
              </div>
              <form className="ds-modal-form" data-ignore-unsaved="true" onSubmit={(e) => void handleAddExpense(e)}>
                <div className="ds-modal-body" style={{ display: "grid", gap: 12 }}>
                  <label className="form-field">
                    <span>Description</span>
                    <input
                      type="text"
                      placeholder="e.g. Dinner, Cab, Groceries"
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                      required
                    />
                  </label>
                  <MoneyField
                    id="split-exp-amount"
                    label="Total amount"
                    value={expAmount}
                    onValueChange={setExpAmount}
                    placeholder="3,000"
                    required
                  />
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <label className="form-field">
                      <span>Paid by</span>
                      <select value={paidById} onChange={(e) => setPaidById(e.target.value)}>
                        {selected.members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.display_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="form-field">
                      <span>Split mode</span>
                      <select value={splitType} onChange={(e) => setSplitType(e.target.value as "equal" | "exact")}>
                        <option value="equal">Equally among all ({selected.members.length})</option>
                        <option value="exact">Exact amounts</option>
                      </select>
                    </label>
                  </div>

                  {splitType === "equal" && (
                    <div
                      style={{
                        padding: "10px 12px",
                        borderRadius: 10,
                        background: "rgba(37,99,235,0.08)",
                        fontSize: 12.8,
                      }}
                    >
                      {equalSharePreview > 0 ? (
                        <>
                          <strong>{formatMoney(expAmount)}</strong> ÷ <strong>{totalParticipants}</strong> people (includes you) ={" "}
                          <strong>{formatMoney(equalSharePreview.toFixed(2))} each</strong>
                        </>
                      ) : (
                        <>Split equally among all <strong>{totalParticipants}</strong> member{totalParticipants === 1 ? "" : "s"} in this group (including you).</>
                      )}
                    </div>
                  )}

                  {splitType === "exact" && (
                    <div className="split-exact-grid">
                      {selected.members.map((m) => (
                        <label key={m.id} className="form-field">
                          <span>{m.display_name}'s share</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            value={exactShares[m.id] || ""}
                            onChange={(e) => setExactShares((curr) => ({ ...curr, [m.id]: e.target.value }))}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                <div className="ds-modal-footer">
                  <button type="button" className="secondary-button" onClick={() => setAddExpenseOpen(false)}>Cancel</button>
                  <button type="submit" className="primary-button" disabled={savingExp || !expDesc.trim() || !expAmount}>
                    {savingExp ? "Saving…" : "Save expense"}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
