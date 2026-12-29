import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../../app/SessionContext";
import { useCustomAlert } from "./CustomAlertService";
import { useModalScrollLock } from "./useModalScrollLock";
import { createTransaction } from "../../features/transactions/api";
import { createLoan } from "../../features/loans/api";
import { createAsset, createLiability } from "../../features/personal-finance/api";
import { createReminder } from "../../features/reminders/api";
import { formatMoney } from "../../shared/formatters";

type IntentId = "expense" | "income" | "savings" | "loan" | "networth" | "reminder";

type Props = {
  open: boolean;
  onClose: () => void;
  onOpenBulkImport?: () => void;
  initialIntent?: IntentId | null;
};

const INTENTS: Array<{
  id: IntentId;
  icon: string;
  title: string;
  desc: string;
  tone: string;
}> = [
  { id: "expense", icon: "💸", title: "I Spent Money", desc: "Bills, food, rent, shopping, EMI", tone: "danger" },
  { id: "income", icon: "💰", title: "I Earned Money", desc: "Bonus, freelance, dividend, refund", tone: "safe" },
  { id: "savings", icon: "📈", title: "Savings / SIP", desc: "FD, mutual funds, gold, PPF", tone: "info" },
  { id: "loan", icon: "🏦", title: "Loan / Bank EMI", desc: "Borrowed or lent with bank & rate", tone: "amber" },
  { id: "networth", icon: "🏠", title: "Asset / Liability", desc: "Update Net Worth balance sheet", tone: "purple" },
  { id: "reminder", icon: "◷", title: "Due Reminder", desc: "Self or recipient email/WhatsApp", tone: "teal" },
];

const QUICK_CATEGORIES: Record<"expense" | "income" | "savings", string[]> = {
  expense: ["food", "housing", "loan-emi", "bills-utilities", "transport", "health", "daily-spending"],
  income: ["bonus", "freelance", "salary", "dividend", "rental-income", "refund"],
  savings: ["mutual-funds", "fixed-deposit", "gold", "ppf", "emergency-fund"],
};

const MONTH_PRESETS = [6, 12, 24, 36, 60, 120, 240];

export function QuickAddModal({ open, onClose, onOpenBulkImport, initialIntent = null }: Props) {
  const { csrfToken, user } = useSession();
  const { showAlert } = useCustomAlert();
  const today = new Date().toISOString().slice(0, 10);
  const currency = user?.preferred_currency || "INR";

  const [intent, setIntent] = useState<IntentId | null>(initialIntent);
  const [saving, setSaving] = useState(false);

  // Common tx fields
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("daily-spending");
  const [dateVal, setDateVal] = useState(today);
  const [repeatMonthly, setRepeatMonthly] = useState(false);
  const [repeatMonths, setRepeatMonths] = useState<number | null>(12);
  const [showMore, setShowMore] = useState(false);
  const [counterparty, setCounterparty] = useState("");
  const [note, setNote] = useState("");

  // Loan fields
  const [loanDir, setLoanDir] = useState<"borrowed" | "lent">("borrowed");
  const [loanBank, setLoanBank] = useState("");
  const [loanCategory, setLoanCategory] = useState("home_loan");
  const [loanRateType, setLoanRateType] = useState<"floating" | "fixed">("floating");
  const [loanRate, setLoanRate] = useState("");
  const [loanTenureYears, setLoanTenureYears] = useState("10");

  // Asset/Liability fields
  const [nwKind, setNwKind] = useState<"asset" | "liability">("asset");
  const [nwType, setNwType] = useState("bank");

  // Reminder fields
  const [remFor, setRemFor] = useState<"self" | "other">("self");
  const [remEmail, setRemEmail] = useState("");

  useModalScrollLock(open, onClose);

  function selectIntent(id: IntentId) {
    setIntent(id);
    setShowMore(false);
    setRepeatMonthly(false);
    if (id === "expense") setCategory("food");
    else if (id === "income") setCategory("bonus");
    else if (id === "savings") {
      setCategory("mutual-funds");
      setRepeatMonthly(true);
    }
  }

  function resetAndClose() {
    setIntent(null);
    setAmount("");
    setDescription("");
    setDateVal(today);
    setRepeatMonthly(false);
    setRepeatMonths(12);
    setShowMore(false);
    setCounterparty("");
    setNote("");
    onClose();
  }

  const numAmt = Number(amount.replace(/,/g, "")) || 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!intent) return;
    if (intent !== "reminder" && numAmt <= 0) {
      showAlert("Please enter a valid positive amount.", "warning");
      return;
    }
    if (!description.trim()) {
      showAlert("Please add a short title or description.", "warning");
      return;
    }
    setSaving(true);
    try {
      if (intent === "expense" || intent === "income" || intent === "savings") {
        await createTransaction(
          {
            kind: intent,
            amount: String(numAmt),
            category: category.trim() || "other",
            description: description.trim(),
            transaction_date: dateVal,
            frequency: repeatMonthly ? "monthly" : "one_time",
            recurring_months: repeatMonthly ? repeatMonths : null,
            counterparty_username: counterparty.trim() || undefined,
            initiator_note: note.trim() || undefined,
          },
          csrfToken,
        );
        showAlert(
          repeatMonthly
            ? `Saved! Auto-tracking ${formatMoney(String(numAmt), currency)}/mo${repeatMonths ? ` for ${repeatMonths} months` : ""}.`
            : "Transaction saved and Overview updated.",
          "success",
        );
      } else if (intent === "loan") {
        const tenureMonths = Math.max(1, (parseInt(loanTenureYears, 10) || 1) * 12);
        await createLoan(
          {
            counterparty_name: description.trim(),
            direction: loanDir,
            principal: String(numAmt),
            outstanding: String(numAmt),
            lender_institution: loanBank.trim(),
            loan_category: loanCategory as never,
            interest_rate_type: loanRateType,
            annual_interest_rate: loanRate.trim() || null,
            tenure_months: tenureMonths,
            has_monthly_repayment: true,
            frequency: "monthly",
            start_date: dateVal,
            due_date: dateVal,
            notes: note.trim(),
          },
          csrfToken,
        );
        showAlert("Loan recorded cleanly — amortization & Net Worth updated.", "success");
      } else if (intent === "networth") {
        if (nwKind === "asset") {
          await createAsset(
            {
              name: description.trim(),
              asset_type: nwType,
              value: String(numAmt),
              as_of_date: dateVal,
              description: note.trim(),
            },
            csrfToken,
          );
          showAlert("Asset added to your Net Worth.", "success");
        } else {
          await createLiability(
            {
              name: description.trim(),
              liability_type: nwType,
              outstanding_amount: String(numAmt),
              due_date: dateVal,
              description: note.trim(),
            },
            csrfToken,
          );
          showAlert("Liability added to your Net Worth.", "success");
        }
      } else if (intent === "reminder") {
        await createReminder(
          {
            title: description.trim(),
            notes: note.trim(),
            due_at: `${dateVal}T09:00:00Z`,
            recipient_type: remFor,
            recipient_email: remFor === "other" ? remEmail.trim() : undefined,
          },
          csrfToken,
        );
        showAlert("Reminder scheduled.", "success");
      }
      window.dispatchEvent(new CustomEvent("dhansetu:sync-tick"));
      resetAndClose();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not save entry.", "error");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return createPortal(
    <div
      className="ds-modal-backdrop ds-platform-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qa-title"
      onClick={resetAndClose}
    >
      <div className="ds-modal ds-platform-modal qa-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ds-platform-header">
          <div>
            <span className="ds-platform-eyebrow">⚡ QUICK ADD</span>
            <h2 id="qa-title">
              {intent ? INTENTS.find((i) => i.id === intent)?.title : "What happened with your money?"}
            </h2>
            <p>
              {intent
                ? "Fill the essentials below — we automatically update your Overview, Cash Flow & Net Worth."
                : "One simple place for expenses, income, EMIs, loans, assets, reminders & bulk imports."}
            </p>
          </div>
          <button className="icon-close-button" type="button" aria-label="Close" onClick={resetAndClose}>
            ×
          </button>
        </div>

        <div className="ds-platform-body">
          {!intent && (
            <>
              <div className="qa-intent-grid">
                {INTENTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`qa-intent-card tone-${item.tone}`}
                    onClick={() => selectIntent(item.id)}
                  >
                    <span className="qa-intent-icon" aria-hidden="true">{item.icon}</span>
                    <div>
                      <strong>{item.title}</strong>
                      <span>{item.desc}</span>
                    </div>
                  </button>
                ))}
              </div>
              {onOpenBulkImport && (
                <button
                  type="button"
                  className="qa-bulk-banner"
                  onClick={() => {
                    resetAndClose();
                    onOpenBulkImport();
                  }}
                >
                  <span aria-hidden="true">📄</span>
                  <div>
                    <strong>Bulk Import from PDF, Excel (.xlsx), or CSV</strong>
                    <span>Upload SBI/HDFC/ICICI EMI statements or download our validated template.</span>
                  </div>
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </>
          )}

          {intent && (
            <form id="qa-form" className="qa-form" onSubmit={(e) => void handleSubmit(e)}>
              <button type="button" className="ls-chip" style={{ width: "fit-content" }} onClick={() => setIntent(null)}>
                ← Choose another type
              </button>

              <div className="qa-grid">
                {intent !== "reminder" && (
                  <label className="qa-field">
                    <span>Amount ({currency}) *</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="e.g. 15000"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      autoFocus
                      required
                    />
                  </label>
                )}

                <label className="qa-field">
                  <span>{intent === "loan" ? "Lender / Person name *" : "Title / Description *"}</span>
                  <input
                    type="text"
                    placeholder={
                      intent === "expense"
                        ? "e.g. Car Loan EMI, Swiggy, Rent"
                        : intent === "income"
                          ? "e.g. Q4 Bonus, Freelance project"
                          : intent === "loan"
                            ? "e.g. SBI Home Loan"
                            : intent === "networth"
                              ? "e.g. HDFC Savings / FD / Credit Card"
                              : "e.g. Pay electricity bill"
                    }
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    required
                  />
                </label>

                <label className="qa-field">
                  <span>{intent === "reminder" ? "Due date *" : "Date *"}</span>
                  <input type="date" value={dateVal} onChange={(e) => setDateVal(e.target.value)} required />
                </label>
              </div>

              {(intent === "expense" || intent === "income" || intent === "savings") && (
                <>
                  <div className="qa-chip-group">
                    <span className="qa-label">Category</span>
                    <div className="qa-chips">
                      {QUICK_CATEGORIES[intent].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          className={`ls-chip${category === cat ? " is-active" : ""}`}
                          onClick={() => setCategory(cat)}
                        >
                          {cat.replace(/-/g, " ")}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="tx-recurring-box">
                    <label className="tx-recurring-toggle" htmlFor="qa-repeat-check">
                      <input
                        id="qa-repeat-check"
                        type="checkbox"
                        checked={repeatMonthly}
                        onChange={(e) => setRepeatMonthly(e.target.checked)}
                      />
                      <span>
                        <strong>Regular every month?</strong>
                        <small>Auto-tracked each month in Overview until finished.</small>
                      </span>
                    </label>
                    {repeatMonthly && (
                      <div className="tx-recurring-presets">
                        {MONTH_PRESETS.map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`ls-chip${repeatMonths === m ? " is-active" : ""}`}
                            onClick={() => setRepeatMonths(m)}
                          >
                            {m} mo
                          </button>
                        ))}
                        <button
                          type="button"
                          className={`ls-chip${repeatMonths === null ? " is-active" : ""}`}
                          onClick={() => setRepeatMonths(null)}
                        >
                          Ongoing
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}

              {intent === "loan" && (
                <div className="qa-grid">
                  <label className="qa-field">
                    <span>Direction</span>
                    <select value={loanDir} onChange={(e) => setLoanDir(e.target.value as "borrowed" | "lent")}>
                      <option value="borrowed">I Borrowed (Liability)</option>
                      <option value="lent">I Lent (Receivable)</option>
                    </select>
                  </label>
                  <label className="qa-field">
                    <span>Bank / Institution</span>
                    <input type="text" placeholder="e.g. SBI, HDFC, ICICI" value={loanBank} onChange={(e) => setLoanBank(e.target.value)} />
                  </label>
                  <label className="qa-field">
                    <span>Category</span>
                    <select value={loanCategory} onChange={(e) => setLoanCategory(e.target.value)}>
                      <option value="home_loan">Home Loan</option>
                      <option value="car_loan">Car / Auto Loan</option>
                      <option value="personal_loan">Personal Loan</option>
                      <option value="education_loan">Education Loan</option>
                      <option value="informal_peer">Friend / Family</option>
                    </select>
                  </label>
                  <label className="qa-field">
                    <span>Rate Type</span>
                    <select value={loanRateType} onChange={(e) => setLoanRateType(e.target.value as "floating" | "fixed")}>
                      <option value="floating">Floating</option>
                      <option value="fixed">Fixed</option>
                    </select>
                  </label>
                  <label className="qa-field">
                    <span>Interest % (optional)</span>
                    <input type="number" step="0.05" placeholder="Auto-estimate if blank" value={loanRate} onChange={(e) => setLoanRate(e.target.value)} />
                  </label>
                  <label className="qa-field">
                    <span>Tenure (Years)</span>
                    <input type="number" min="1" max="40" value={loanTenureYears} onChange={(e) => setLoanTenureYears(e.target.value)} />
                  </label>
                </div>
              )}

              {intent === "networth" && (
                <div className="qa-grid">
                  <label className="qa-field">
                    <span>Type</span>
                    <select value={nwKind} onChange={(e) => setNwKind(e.target.value as "asset" | "liability")}>
                      <option value="asset">Asset (I Own +)</option>
                      <option value="liability">Liability (I Owe −)</option>
                    </select>
                  </label>
                  <label className="qa-field">
                    <span>Category</span>
                    <select value={nwType} onChange={(e) => setNwType(e.target.value)}>
                      {nwKind === "asset" ? (
                        <>
                          <option value="bank">Bank Balance</option>
                          <option value="fixed_deposit">Fixed Deposit</option>
                          <option value="mutual_funds">Mutual Funds</option>
                          <option value="stocks">Stocks</option>
                          <option value="gold">Gold</option>
                          <option value="property">Property</option>
                          <option value="cash">Cash</option>
                        </>
                      ) : (
                        <>
                          <option value="credit_card">Credit Card Due</option>
                          <option value="home_loan">Home Loan</option>
                          <option value="personal_loan">Personal Loan</option>
                          <option value="borrowed">Borrowed Money</option>
                          <option value="other">Other Due</option>
                        </>
                      )}
                    </select>
                  </label>
                </div>
              )}

              {intent === "reminder" && (
                <div className="qa-grid">
                  <label className="qa-field">
                    <span>Send to</span>
                    <select value={remFor} onChange={(e) => setRemFor(e.target.value as "self" | "other")}>
                      <option value="self">For me (use my email)</option>
                      <option value="other">For someone else</option>
                    </select>
                  </label>
                  {remFor === "other" && (
                    <label className="qa-field">
                      <span>Recipient email</span>
                      <input type="email" placeholder="person@example.com" value={remEmail} onChange={(e) => setRemEmail(e.target.value)} required />
                    </label>
                  )}
                </div>
              )}

              <button type="button" className="qa-more-toggle" onClick={() => setShowMore((m) => !m)}>
                {showMore ? "− Hide extra options" : "+ More details (note, counterparty)"}
              </button>
              {showMore && (
                <div className="qa-grid">
                  {(intent === "expense" || intent === "income" || intent === "savings") && (
                    <label className="qa-field">
                      <span>Counterparty username (optional)</span>
                      <input type="text" placeholder="For 2-party approval" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
                    </label>
                  )}
                  <label className="qa-field">
                    <span>Note / context</span>
                    <input type="text" placeholder="Optional note" value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                </div>
              )}

              {numAmt > 0 && intent !== "reminder" && (
                <div className="qa-impact-strip">
                  {intent === "expense" &&
                    `Impact: Reduces left-over cash by ${formatMoney(String(numAmt), currency)}${repeatMonthly && repeatMonths ? ` (Total: ${formatMoney(String(numAmt * repeatMonths), currency)} over ${repeatMonths} mo)` : ""}`}
                  {intent === "income" &&
                    `Impact: Adds +${formatMoney(String(numAmt), currency)} to your ${repeatMonthly ? "monthly" : "period"} earnings.`}
                  {intent === "savings" &&
                    `Impact: Records ${formatMoney(String(numAmt), currency)} toward savings${repeatMonthly && repeatMonths ? ` (${formatMoney(String(numAmt * repeatMonths), currency)} over ${repeatMonths} mo)` : ""}.`}
                  {intent === "loan" &&
                    `Impact: ${loanDir === "borrowed" ? "Adds liability" : "Adds receivable"} of ${formatMoney(String(numAmt), currency)} to Net Worth.`}
                  {intent === "networth" &&
                    `Impact: ${nwKind === "asset" ? "Increases" : "Decreases"} Net Worth by ${formatMoney(String(numAmt), currency)}.`}
                </div>
              )}
            </form>
          )}
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            All numbers sync live across Overview, Reports &amp; Ledger.
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="secondary-button" onClick={resetAndClose}>
              Cancel
            </button>
            {intent && (
              <button type="submit" form="qa-form" className="primary-button" disabled={saving}>
                {saving ? "Saving…" : "Save now"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
