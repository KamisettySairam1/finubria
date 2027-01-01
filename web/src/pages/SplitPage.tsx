import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../app/SessionContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { MoneyField } from "../components/ui/FormField";
import { apiRequest } from "../shared/api";
import { formatMoney } from "../shared/formatters";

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
  const [groups, setGroups] = useState<SplitGroup[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [newName, setNewName] = useState("");
  const [newMembers, setNewMembers] = useState("");
  const [creating, setCreating] = useState(false);

  const [addMemberName, setAddMemberName] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [paidById, setPaidById] = useState("");
  const [splitType, setSplitType] = useState<"equal" | "exact">("equal");
  const [exactShares, setExactShares] = useState<Record<string, string>>({});
  const [savingExp, setSavingExp] = useState(false);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);

  const selected = groups.find((g) => g.id === selectedId) ?? groups[0] ?? null;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<SplitGroup[]>("/splits/");
      setGroups(data);
      setSelectedId((curr) => (curr && data.some((g) => g.id === curr) ? curr : data[0]?.id ?? null));
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not load split groups.", "error");
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    void load();
  }, [load]);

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

  useEffect(() => {
    if (selected?.members.length && !selected.members.some((m) => m.id === paidById)) {
      setPaidById(selected.members[0].id);
    }
  }, [selected, paidById]);

  function replaceGroup(updated: SplitGroup) {
    setGroups((curr) => {
      const exists = curr.some((g) => g.id === updated.id);
      return exists ? curr.map((g) => (g.id === updated.id ? updated : g)) : [updated, ...curr];
    });
    setSelectedId(updated.id);
  }

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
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
      showAlert(`Split group "${created.name}" created!`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not create split group.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!selected || !addMemberName.trim()) return;
    try {
      const updated = await apiRequest<SplitGroup>(`/splits/${selected.id}/members/`, {
        method: "POST",
        csrfToken,
        body: { name: addMemberName.trim() },
      });
      replaceGroup(updated);
      setAddMemberName("");
      showAlert("Member added to split group.", "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not add member.", "error");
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
      showAlert("Expense split and balances updated!", "success");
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

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">SHARED EXPENSES</p>
          <h1>Split</h1>
          <p className="welcome-copy">
            Split trips, rent, dinners, or shared bills equally or by exact amounts — see who owes whom and settle up cleanly.
          </p>
        </div>
      </section>

      <div className="split-layout">
        <aside className="panel split-sidebar">
          <form className="split-create-form" data-ignore-unsaved="true" onSubmit={(e) => void handleCreateGroup(e)}>
            <strong style={{ fontSize: 13 }}>New split group</strong>
            <input
              type="text"
              placeholder="e.g. Goa Trip, Flat 402"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
            <input
              type="text"
              placeholder="Friends / @usernames (comma separated)"
              value={newMembers}
              onChange={(e) => setNewMembers(e.target.value)}
            />
            <button type="submit" className="primary-button" disabled={creating || !newName.trim()}>
              {creating ? "Creating…" : "+ Create split group"}
            </button>
          </form>

          <div className="split-group-list">
            {loading && groups.length === 0 ? (
              <p className="approval-meta">Loading split groups…</p>
            ) : groups.length === 0 ? (
              <p className="approval-meta">No split groups yet. Create your first one above.</p>
            ) : (
              groups.map((g) => (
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
              <p className="approval-meta">Add friends by name or Finubria @username — even if they haven't joined yet.</p>
            </div>
          ) : (
            <>
              <div className="panel split-head-card">
                <div>
                  <h2>{selected.name}</h2>
                  <p className="approval-meta">
                    Total spend: <strong>{formatMoney(selected.total_spend)}</strong> · {selected.member_count} members
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <button type="button" className="secondary-button" onClick={() => void handleCopySplitLink()}>
                    🔗 Share link
                  </button>
                  <form className="split-inline-member" data-ignore-unsaved="true" onSubmit={(e) => void handleAddMember(e)}>
                    <input
                      type="text"
                      placeholder="Add name or @username"
                      value={addMemberName}
                      onChange={(e) => setAddMemberName(e.target.value)}
                    />
                    <button type="submit" className="secondary-button" disabled={!addMemberName.trim()}>
                      + Add person
                    </button>
                  </form>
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
                <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>Add shared expense</h3>
                <form className="split-expense-form" data-ignore-unsaved="true" onSubmit={(e) => void handleAddExpense(e)}>
                  <input
                    type="text"
                    placeholder="What was this expense? (e.g. Dinner, Cab)"
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    required
                  />
                  <MoneyField
                    id="split-exp-amount"
                    label="Amount"
                    value={expAmount}
                    onValueChange={setExpAmount}
                    placeholder="1,200"
                    required
                  />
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
                      <option value="equal">Equally among all</option>
                      <option value="exact">Exact amounts</option>
                    </select>
                  </label>
                  {splitType === "exact" && (
                    <div className="split-exact-grid" style={{ gridColumn: "1 / -1" }}>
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
                  <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
                    <button type="submit" className="primary-button" disabled={savingExp || !expDesc.trim() || !expAmount}>
                      {savingExp ? "Saving…" : "Add expense"}
                    </button>
                  </div>
                </form>
              </div>

              <div className="panel" style={{ padding: 16 }}>
                <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>Activity</h3>
                {selected.expenses.length === 0 ? (
                  <p className="approval-meta">No expenses recorded yet.</p>
                ) : (
                  <div className="split-expense-list">
                    {selected.expenses.map((exp) => (
                      <div className={`split-expense-row${exp.is_settlement ? " is-settlement" : ""}`} key={exp.id}>
                        <div>
                          <strong>{exp.description}</strong>
                          <small>
                            {exp.expense_date} · {exp.is_settlement ? "Settlement" : `Paid by ${exp.paid_by_name} (${exp.split_type})`}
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
    </>
  );
}
