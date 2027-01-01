import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSession } from "../app/SessionContext";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { MoneyField } from "../components/ui/FormField";
import { apiRequest } from "../shared/api";
import { formatMoney } from "../shared/formatters";

type MutualAgreementItem = {
  id: string;
  display_id: string;
  title: string;
  agreement_mode: "physical" | "virtual";
  direction: "initiator_paid" | "counterparty_paid";
  amount: string;
  currency: string;
  transaction_date: string;
  terms: string;
  reference_note: string;
  status: "pending" | "mutually_agreed" | "rejected" | "cancelled";
  initiator_username: string;
  initiator_name: string;
  counterparty_username: string;
  counterparty_name: string;
  is_initiator: boolean;
  initiator_approved_at: string | null;
  counterparty_approved_at: string | null;
  rejection_reason: string;
  can_respond: boolean;
  can_cancel: boolean;
};

export function AgreementsPage() {
  const { csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const [items, setItems] = useState<MutualAgreementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const [username, setUsername] = useState("");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"physical" | "virtual">("virtual");
  const [direction, setDirection] = useState<"initiator_paid" | "counterparty_paid">("initiator_paid");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [terms, setTerms] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<MutualAgreementItem[]>("/agreements/");
      setItems(data);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not load mutual agreements.", "error");
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !title.trim() || !amount) return;
    setCreating(true);
    try {
      const created = await apiRequest<MutualAgreementItem>("/agreements/", {
        method: "POST",
        csrfToken,
        body: {
          counterparty_username: username.trim().replace(/^@/, ""),
          title: title.trim(),
          amount,
          agreement_mode: mode,
          direction,
          transaction_date: txDate,
          terms: terms.trim(),
        },
      });
      setItems((curr) => [created, ...curr]);
      setUsername("");
      setTitle("");
      setAmount("");
      setTerms("");
      showAlert(`Mutual agreement ${created.display_id} sent for approval!`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not create mutual agreement.", "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleRespond(id: string, action: "approve" | "reject" | "cancel", reason = "") {
    setBusyId(id);
    try {
      const updated = await apiRequest<MutualAgreementItem>(`/agreements/${id}/respond/`, {
        method: "POST",
        csrfToken,
        body: { action, reason },
      });
      setItems((curr) => curr.map((item) => (item.id === id ? updated : item)));
      setRejectId(null);
      setRejectReason("");
      showAlert(
        action === "approve"
          ? "Confirmed! Both parties have now mutually agreed."
          : action === "reject"
            ? "Agreement rejected."
            : "Agreement cancelled.",
        action === "approve" ? "success" : "warning",
      );
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not update agreement.", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <section className="page-heading">
        <div>
          <p className="eyebrow">DUAL APPROVAL</p>
          <h1>Mutual Agreements</h1>
          <p className="welcome-copy">
            Record physical (cash) or virtual (UPI/bank) transactions with another Finubria member — once both approve, the record is locked as mutually agreed.
          </p>
        </div>
      </section>

      <section className="panel form-panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading form-panel-heading">
          <div>
            <h2>Create mutual agreement</h2>
            <p>Your side is signed on creation; the other member approves or rejects.</p>
          </div>
        </div>
        <form className="entity-form" data-ignore-unsaved="true" onSubmit={(e) => void handleCreate(e)}>
          <label className="form-field">
            <span>Other member @username</span>
            <input
              type="text"
              placeholder="e.g. ravi_k"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </label>
          <label className="form-field">
            <span>Transaction title</span>
            <input
              type="text"
              placeholder="e.g. Hand loan for shop deposit"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <MoneyField
            id="agreement-amount"
            label="Amount"
            value={amount}
            onValueChange={setAmount}
            placeholder="25,000"
            required
          />
          <label className="form-field">
            <span>Transaction mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as "physical" | "virtual")}>
              <option value="virtual">Virtual (UPI / Bank / Online)</option>
              <option value="physical">Physical (Cash / In-person)</option>
            </select>
          </label>
          <label className="form-field">
            <span>Direction</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value as "initiator_paid" | "counterparty_paid")}>
              <option value="initiator_paid">I paid / lent to them</option>
              <option value="counterparty_paid">They paid / lent to me</option>
            </select>
          </label>
          <label className="form-field">
            <span>Date</span>
            <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} required />
          </label>
          <label className="form-field" style={{ gridColumn: "1 / -1" }}>
            <span>Terms / Notes (optional)</span>
            <textarea
              rows={2}
              placeholder="e.g. Repay by June 2027, cash handed at office."
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
            />
          </label>
          <div className="form-actions" style={{ gridColumn: "1 / -1" }}>
            <button type="submit" className="primary-button" disabled={creating || !username.trim() || !title.trim() || !amount}>
              {creating ? "Sending…" : "Send for mutual approval"}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" style={{ padding: 16 }}>
        <div className="panel-heading" style={{ marginBottom: 12 }}>
          <div>
            <h2>Your agreements</h2>
            <p>{items.length} record{items.length === 1 ? "" : "s"}</p>
          </div>
        </div>
        {loading ? (
          <p className="approval-meta">Loading agreements…</p>
        ) : items.length === 0 ? (
          <p className="approval-meta">No mutual agreements yet. Send one above to get dual sign-off.</p>
        ) : (
          <div className="agr-list">
            {items.map((item) => (
              <article className="agr-card" key={item.id}>
                <div className="agr-card-top">
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="display-id-pill">{item.display_id}</span>
                      <span className={`status-pill status-${item.status === "mutually_agreed" ? "approved" : item.status === "pending" ? "pending" : "rejected"}`}>
                        {item.status === "mutually_agreed"
                          ? "✓ Mutually agreed"
                          : item.status === "pending"
                            ? "Pending approval"
                            : item.status === "rejected"
                              ? "Rejected"
                              : "Cancelled"}
                      </span>
                      <span className="display-id-pill">
                        {item.agreement_mode === "physical" ? "Cash / Physical" : "Virtual / Online"}
                      </span>
                    </div>
                    <h3 style={{ margin: "8px 0 4px" }}>{item.title}</h3>
                    <p className="approval-meta" style={{ margin: 0 }}>
                      {item.initiator_name} (@{item.initiator_username}) ↔ {item.counterparty_name} (@{item.counterparty_username}) · {item.transaction_date}
                    </p>
                  </div>
                  <strong className="agr-amount">{formatMoney(item.amount)}</strong>
                </div>

                {item.terms && <p style={{ margin: "8px 0 0", fontSize: 13 }}>{item.terms}</p>}
                {item.rejection_reason && (
                  <p className="inline-alert" style={{ margin: "8px 0 0" }}>
                    Reason: {item.rejection_reason}
                  </p>
                )}

                <div className="agr-approval-row">
                  <span className={item.initiator_approved_at ? "amount-safe" : "approval-meta"}>
                    {item.initiator_approved_at ? "✓" : "○"} {item.initiator_username} approved
                  </span>
                  <span className={item.counterparty_approved_at ? "amount-safe" : "approval-meta"}>
                    {item.counterparty_approved_at ? "✓" : "○"} {item.counterparty_username} approved
                  </span>
                </div>

                {(item.can_respond || item.can_cancel) && (
                  <div className="agr-actions">
                    {item.can_respond && (
                      <>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={busyId === item.id}
                          onClick={() => void handleRespond(item.id, "approve")}
                        >
                          {busyId === item.id ? "Confirming…" : "Approve & confirm"}
                        </button>
                        {rejectId === item.id ? (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: 1 }}>
                            <input
                              type="text"
                              placeholder="Optional reason for rejecting"
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              style={{ flex: 1, minWidth: 160 }}
                            />
                            <button
                              type="button"
                              className="confirm-destructive-button"
                              disabled={busyId === item.id}
                              onClick={() => void handleRespond(item.id, "reject", rejectReason)}
                            >
                              Confirm reject
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => setRejectId(item.id)}
                          >
                            Reject
                          </button>
                        )}
                      </>
                    )}
                    {item.can_cancel && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busyId === item.id}
                        onClick={() => void handleRespond(item.id, "cancel")}
                      >
                        Cancel request
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
