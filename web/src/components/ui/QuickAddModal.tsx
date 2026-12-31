import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../../app/SessionContext";
import { useI18n } from "../../i18n/I18nContext";
import { useCustomAlert } from "./CustomAlertService";
import { MoneyField } from "./FormField";
import { useModalScrollLock } from "./useModalScrollLock";
import { createTransaction } from "../../features/transactions/api";
import { createLoan } from "../../features/loans/api";
import {
  bankInstitutionSuggestions,
  benchmarkSuggestions,
  estimateIndicativeRate,
  loanCategoryOptions,
  previewEmi,
  type LoanCategory,
} from "../../features/loans/loanCatalog";
import {
  createAsset,
  createBudget,
  createGoal,
  createLiability,
} from "../../features/personal-finance/api";
import { createReminder } from "../../features/reminders/api";
import { formatMoney } from "../../shared/formatters";

type IntentId =
  | "expense"
  | "income"
  | "savings"
  | "loan"
  | "networth"
  | "budget"
  | "goal"
  | "reminder";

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
  destination: string;
  tone: string;
}> = [
  { id: "expense", icon: "💸", title: "Expense / Bill", desc: "Food, rent, EMI, shopping + receipt", destination: "Transactions", tone: "danger" },
  { id: "income", icon: "💰", title: "Income / Bonus", desc: "Bonus, freelance, dividend, refund", destination: "Transactions", tone: "safe" },
  { id: "savings", icon: "📈", title: "Savings / SIP", desc: "FD, mutual funds, gold, PPF", destination: "Transactions", tone: "info" },
  { id: "loan", icon: "🏦", title: "Loan / Bank EMI", desc: "Borrowed or lent with bank & EMI calc", destination: "Loans", tone: "amber" },
  { id: "networth", icon: "🏠", title: "Asset / Liability", desc: "Balance sheet & Net Worth item", destination: "Personal Finance", tone: "purple" },
  { id: "budget", icon: "🎯", title: "Monthly Budget", desc: "Set category spending cap", destination: "Personal Finance · Budgets", tone: "teal" },
  { id: "goal", icon: "🏆", title: "Financial Goal", desc: "Emergency fund, car, travel target", destination: "Personal Finance · Goals", tone: "safe" },
  { id: "reminder", icon: "◷", title: "Due Reminder", desc: "Self or recipient email/WhatsApp alert", destination: "Reminders", tone: "amber" },
];

const QUICK_CATEGORIES: Record<"expense" | "income" | "savings" | "budget", string[]> = {
  expense: ["food", "housing", "loan-emi", "bills-utilities", "transport", "health", "daily-spending"],
  income: ["bonus", "freelance", "salary", "dividend", "rental-income", "refund"],
  savings: ["mutual-funds", "fixed-deposit", "gold", "ppf", "emergency-fund"],
  budget: ["food", "housing", "daily-spending", "transport", "bills-utilities", "health"],
};

const MONTH_PRESETS = [6, 12, 24, 36, 60, 120, 240];

export function QuickAddModal({ open, onClose, onOpenBulkImport, initialIntent = null }: Props) {
  const { csrfToken, user } = useSession();
  const { t } = useI18n();
  const { showAlert } = useCustomAlert();
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);
  const currency = user?.preferred_currency || "INR";

  const [intent, setIntent] = useState<IntentId | null>(initialIntent);
  const [saving, setSaving] = useState(false);

  // Common fields
  const [amount, setAmount] = useState("");
  const [currentProgress, setCurrentProgress] = useState("0");
  const [goalStatus, setGoalStatus] = useState<"active" | "paused" | "completed">("active");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("food");
  const [dateVal, setDateVal] = useState(today);
  const [dueDateVal, setDueDateVal] = useState(today);
  const [budgetMonth, setBudgetMonth] = useState(currentMonth);
  const [repeatMonthly, setRepeatMonthly] = useState(false);
  const [repeatMonths, setRepeatMonths] = useState<number | null>(12);
  const [showMore, setShowMore] = useState(false);
  const [counterparty, setCounterparty] = useState("");
  const [note, setNote] = useState("");

  // Optional receipt upload (for Transactions) with preview thumbnail
  const [receiptData, setReceiptData] = useState("");
  const [receiptMime, setReceiptMime] = useState("");
  const [receiptName, setReceiptName] = useState("");

  // Loan parity fields
  const [loanDir, setLoanDir] = useState<"borrowed" | "lent">("borrowed");
  const [loanBank, setLoanBank] = useState("");
  const [loanCategory, setLoanCategory] = useState<LoanCategory>("home_loan");
  const [loanRateType, setLoanRateType] = useState<"floating" | "fixed" | "interest_free">("floating");
  const [loanRate, setLoanRate] = useState("");
  const [loanBenchmark, setLoanBenchmark] = useState("");
  const [loanOutstanding, setLoanOutstanding] = useState("");
  const [loanTenureYears, setLoanTenureYears] = useState("10");
  const [loanHasMonthlyEmi, setLoanHasMonthlyEmi] = useState(true);
  const [loanProcessingFee, setLoanProcessingFee] = useState("");

  // Asset / Liability fields
  const [nwKind, setNwKind] = useState<"asset" | "liability">("asset");
  const [nwType, setNwType] = useState("bank");

  // Reminder parity fields
  const [remFor, setRemFor] = useState<"self" | "other">("self");
  const [remTime, setRemTime] = useState("09:00");
  const [remName, setRemName] = useState("");
  const [remEmail, setRemEmail] = useState("");
  const [remPhone, setRemPhone] = useState("");

  useModalScrollLock(open, onClose);

  function selectIntent(id: IntentId) {
    setIntent(id);
    setShowMore(false);
    setRepeatMonthly(id === "savings");
    if (id === "expense" || id === "budget") setCategory("food");
    else if (id === "income") setCategory("bonus");
    else if (id === "savings") setCategory("mutual-funds");
    if (id === "networth") setNwType(nwKind === "asset" ? "bank" : "credit_card");
  }

  function resetAndClose() {
    setIntent(null);
    setAmount("");
    setCurrentProgress("0");
    setGoalStatus("active");
    setDescription("");
    setDateVal(today);
    setDueDateVal(today);
    setBudgetMonth(currentMonth);
    setRepeatMonthly(false);
    setRepeatMonths(12);
    setShowMore(false);
    setCounterparty("");
    setNote("");
    setReceiptData("");
    setReceiptMime("");
    setReceiptName("");
    setLoanOutstanding("");
    setLoanBenchmark("");
    setLoanProcessingFee("");
    setRemName("");
    setRemEmail("");
    setRemPhone("");
    onClose();
  }

  function handlePickReceipt(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      showAlert("Choose a JPEG, PNG, or WebP receipt image.", "warning");
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      showAlert("Receipt must be smaller than 2.5 MB.", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptData(String(reader.result || ""));
      setReceiptMime(file.type);
      setReceiptName(file.name.slice(0, 160));
    };
    reader.readAsDataURL(file);
  }

  const numAmt = Number(String(amount).replace(/,/g, "")) || 0;
  const numOutstanding = Number(String(loanOutstanding).replace(/,/g, "")) || 0;
  const numProgress = Number(String(currentProgress).replace(/,/g, "")) || 0;
  const activeMeta = intent ? INTENTS.find((i) => i.id === intent) : null;

  const loanEstimate = useMemo(() => {
    if (intent !== "loan" || numAmt <= 0 || !loanHasMonthlyEmi) return null;
    const months = Math.max(1, (parseInt(loanTenureYears, 10) || 1) * 12);
    const est = estimateIndicativeRate(loanCategory, loanBank, loanRateType);
    const usedRate =
      loanRateType === "interest_free"
        ? 0
        : loanRate.trim() !== "" && Number.isFinite(Number(loanRate))
          ? Number(loanRate)
          : est.rate;
    const emiObj = previewEmi(numOutstanding > 0 ? numOutstanding : numAmt, usedRate, months);
    return {
      emi: emiObj?.emi ?? null,
      totalInterest: emiObj?.totalInterest ?? 0,
      usedRate,
      isEstimated: loanRate.trim() === "" && loanRateType !== "interest_free",
      months,
    };
  }, [intent, numAmt, numOutstanding, loanHasMonthlyEmi, loanTenureYears, loanCategory, loanRateType, loanBank, loanRate]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!intent) return;
    if (intent !== "reminder" && numAmt <= 0) {
      showAlert("Please enter a valid positive amount.", "warning");
      return;
    }
    if (intent !== "budget" && !description.trim()) {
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
            receipt_image_data: receiptData || undefined,
            receipt_mime_input: receiptMime || undefined,
            receipt_filename_input: receiptName || undefined,
          },
          csrfToken,
        );
        showAlert(
          repeatMonthly
            ? `Saved to Transactions! Tracking ${formatMoney(String(numAmt), currency)}/mo${repeatMonths ? ` for ${repeatMonths} months` : ""}.`
            : "Saved to Transactions — Overview updated.",
          "success",
        );
      } else if (intent === "loan") {
        const tenureMonths = Math.max(1, (parseInt(loanTenureYears, 10) || 1) * 12);
        await createLoan(
          {
            counterparty_name: description.trim(),
            direction: loanDir,
            principal: String(numAmt),
            outstanding: String(numOutstanding > 0 ? numOutstanding : numAmt),
            lender_institution: loanBank.trim(),
            loan_category: loanCategory,
            interest_rate_type: loanRateType,
            annual_interest_rate: loanRateType === "interest_free" ? "0" : loanRate.trim() || null,
            benchmark_name: loanBenchmark.trim() || undefined,
            processing_fee: loanProcessingFee ? String(Number(loanProcessingFee.replace(/,/g, "")) || 0) : undefined,
            tenure_months: loanHasMonthlyEmi ? tenureMonths : null,
            has_monthly_repayment: loanHasMonthlyEmi,
            frequency: loanHasMonthlyEmi ? "monthly" : "one_time",
            monthly_emi: loanEstimate?.emi ? String(loanEstimate.emi) : null,
            start_date: dateVal,
            due_date: dueDateVal || dateVal,
            notes: note.trim(),
          },
          csrfToken,
        );
        showAlert("Saved to Loans — amortization & Net Worth updated.", "success");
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
          showAlert("Asset added to Personal Finance & Net Worth.", "success");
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
          showAlert("Liability added to Personal Finance & Net Worth.", "success");
        }
      } else if (intent === "budget") {
        await createBudget(
          {
            month: budgetMonth,
            category: category.trim() || "food",
            limit_amount: String(numAmt),
          },
          csrfToken,
        );
        showAlert(`Monthly budget set for ${category} (${budgetMonth}).`, "success");
      } else if (intent === "goal") {
        await createGoal(
          {
            name: description.trim(),
            target_amount: String(numAmt),
            current_amount: String(Math.min(numAmt, Math.max(0, numProgress))),
            target_date: dateVal,
            status: goalStatus,
            description: note.trim(),
          },
          csrfToken,
        );
        showAlert("Financial goal added to Personal Finance.", "success");
      } else if (intent === "reminder") {
        await createReminder(
          {
            title: description.trim(),
            notes: note.trim(),
            due_at: `${dateVal}T${remTime || "09:00"}:00Z`,
            recipient_type: remFor,
            recipient_name: remFor === "other" ? remName.trim() : undefined,
            recipient_email: remFor === "other" ? remEmail.trim() : undefined,
            recipient_phone: remFor === "other" ? remPhone.trim() : undefined,
          },
          csrfToken,
        );
        showAlert("Reminder scheduled.", "success");
      }
      window.dispatchEvent(new CustomEvent("app:sync-tick"));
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
            <span className="ds-platform-eyebrow">
              ⚡ {t("qa.eyebrow", "QUICK ADD")} {activeMeta ? `· → ${activeMeta.destination.toUpperCase()}` : ""}
            </span>
            <h2 id="qa-title">
              {activeMeta ? t(`qa.${activeMeta.id}`, activeMeta.title) : t("qa.title", "What would you like to add?")}
            </h2>
            <p>
              {activeMeta
                ? `Saves directly into ${activeMeta.destination} and updates Overview live.`
                : t("qa.subtitle", "Choose a category below — saves to the right section and updates Overview live.")}
            </p>
          </div>
          <button className="icon-close-button" type="button" aria-label={t("common.close", "Close")} onClick={resetAndClose}>
            ×
          </button>
        </div>

        <div className="ds-platform-body">
          {!intent && (
            <div className="ds-form-step-enter" style={{ display: "grid", gap: 12 }}>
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
                      <strong>{t(`qa.${item.id}`, item.title)}</strong>
                      <span>{t(`qa.${item.id}Desc`, item.desc)}</span>
                      <small className="qa-dest-chip">{item.destination}</small>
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
                    <strong>{t("qa.bulkTitle", "Bulk Import from PDF, Excel (.xlsx), or CSV")}</strong>
                    <span>{t("qa.bulkDesc", "Upload SBI/HDFC/ICICI EMI statements or download our validated template.")}</span>
                  </div>
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          )}

          {intent && (
            <form
              key={intent}
              id="qa-form"
              className="qa-form ds-form-step-enter"
              onSubmit={(e) => void handleSubmit(e)}
            >
              <div className="qa-step-bar">
                <button type="button" className="ls-chip" onClick={() => setIntent(null)}>
                  {t("qa.allOptions", "← All options")}
                </button>
                <span className="qa-dest-badge">→ {activeMeta?.destination}</span>
              </div>

              <div className="qa-grid">
                {intent !== "reminder" && (
                  <MoneyField
                    id="qa-amount"
                    label={
                      intent === "budget"
                        ? `Monthly Limit (${currency})`
                        : intent === "goal"
                          ? `Target Amount (${currency})`
                          : intent === "loan"
                            ? `Principal Amount (${currency})`
                            : `Amount (${currency})`
                    }
                    value={amount}
                    onValueChange={setAmount}
                    placeholder="e.g. 15,000"
                    required
                  />
                )}

                {intent === "goal" && (
                  <>
                    <MoneyField
                      id="qa-goal-progress"
                      label={`Already Saved (${currency})`}
                      value={currentProgress}
                      onValueChange={setCurrentProgress}
                      placeholder="0"
                    />
                    <label className="qa-field">
                      <span>Status</span>
                      <select
                        value={goalStatus}
                        onChange={(e) => setGoalStatus(e.target.value as "active" | "paused" | "completed")}
                      >
                        <option value="active">Active</option>
                        <option value="paused">Paused</option>
                        <option value="completed">Completed</option>
                      </select>
                    </label>
                  </>
                )}

                {intent !== "budget" && (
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
                                ? "e.g. HDFC FD / Credit Card"
                                : intent === "goal"
                                  ? "e.g. Emergency Fund"
                                  : "e.g. Pay electricity bill"
                      }
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      required
                    />
                  </label>
                )}

                {intent === "budget" ? (
                  <label className="qa-field">
                    <span>Month *</span>
                    <input
                      type="month"
                      value={budgetMonth}
                      onChange={(e) => setBudgetMonth(e.target.value)}
                      required
                    />
                  </label>
                ) : (
                  <label className="qa-field">
                    <span>
                      {intent === "reminder"
                        ? "Due date *"
                        : intent === "goal"
                          ? "Target date *"
                          : intent === "loan"
                            ? "Start date *"
                            : "Date *"}
                    </span>
                    <input type="date" value={dateVal} onChange={(e) => setDateVal(e.target.value)} required />
                  </label>
                )}

                {intent === "reminder" && (
                  <label className="qa-field">
                    <span>Time</span>
                    <input type="time" value={remTime} onChange={(e) => setRemTime(e.target.value)} />
                  </label>
                )}
              </div>

              {(intent === "expense" || intent === "income" || intent === "savings" || intent === "budget") && (
                <div className="qa-chip-group">
                  <span className="qa-label">Category (pick or type custom)</span>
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
                  <input
                    type="text"
                    className="qa-custom-cat-input"
                    placeholder="Or type custom category (e.g. gym, pets, gifts)…"
                    maxLength={64}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    aria-label="Custom category"
                  />
                </div>
              )}

              {(intent === "expense" || intent === "income" || intent === "savings") && (
                <>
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

                  <div className="qa-receipt-row">
                    <label className="ls-chip qa-receipt-btn" htmlFor="qa-receipt-file">
                      📎 {receiptName ? `Receipt: ${receiptName}` : "Attach receipt photo (optional)"}
                    </label>
                    <input
                      id="qa-receipt-file"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      hidden
                      onChange={handlePickReceipt}
                    />
                    {receiptName && (
                      <button
                        type="button"
                        className="ls-chip"
                        onClick={() => {
                          setReceiptData("");
                          setReceiptMime("");
                          setReceiptName("");
                        }}
                      >
                        Remove ×
                      </button>
                    )}
                  </div>
                  {receiptData && (
                    <img className="tx-receipt-thumb" src={receiptData} alt="Selected receipt preview" />
                  )}
                </>
              )}

              {intent === "loan" && (
                <>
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
                      <input
                        type="text"
                        list="qa-banks-list"
                        placeholder="e.g. SBI, HDFC, ICICI"
                        value={loanBank}
                        onChange={(e) => setLoanBank(e.target.value)}
                      />
                      <datalist id="qa-banks-list">
                        {bankInstitutionSuggestions.map((b) => (
                          <option key={b.value} value={b.value} />
                        ))}
                      </datalist>
                    </label>
                    <label className="qa-field">
                      <span>Category</span>
                      <select value={loanCategory} onChange={(e) => setLoanCategory(e.target.value as LoanCategory)}>
                        {loanCategoryOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="qa-field">
                      <span>Rate Type</span>
                      <select value={loanRateType} onChange={(e) => setLoanRateType(e.target.value as "floating" | "fixed" | "interest_free")}>
                        <option value="floating">Floating</option>
                        <option value="fixed">Fixed</option>
                        <option value="interest_free">0% / Interest-Free</option>
                      </select>
                    </label>
                    {loanRateType !== "interest_free" && (
                      <label className="qa-field">
                        <span>Interest % p.a. (auto if blank)</span>
                        <input
                          type="number"
                          step="0.05"
                          placeholder="Auto-estimate if blank"
                          value={loanRate}
                          onChange={(e) => setLoanRate(e.target.value)}
                        />
                      </label>
                    )}
                    <label className="qa-field">
                      <span>Due / End Date</span>
                      <input type="date" value={dueDateVal} onChange={(e) => setDueDateVal(e.target.value)} />
                    </label>
                  </div>

                  <div className="tx-recurring-box">
                    <label className="tx-recurring-toggle" htmlFor="qa-loan-emi-check">
                      <input
                        id="qa-loan-emi-check"
                        type="checkbox"
                        checked={loanHasMonthlyEmi}
                        onChange={(e) => setLoanHasMonthlyEmi(e.target.checked)}
                      />
                      <span>
                        <strong>Monthly EMI / Repayment Plan</strong>
                        <small>Auto-calculates EMI &amp; prepares your floating-rate shock test.</small>
                      </span>
                    </label>
                    {loanHasMonthlyEmi && (
                      <div className="qa-grid">
                        <label className="qa-field">
                          <span>Tenure (Years)</span>
                          <input
                            type="number"
                            min="1"
                            max="40"
                            value={loanTenureYears}
                            onChange={(e) => setLoanTenureYears(e.target.value)}
                          />
                        </label>
                        <MoneyField
                          id="qa-loan-outstanding"
                          label={`Current Outstanding (${currency})`}
                          value={loanOutstanding}
                          onValueChange={setLoanOutstanding}
                          placeholder="Same as principal if blank"
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              {intent === "networth" && (
                <div className="qa-grid">
                  <label className="qa-field">
                    <span>Type</span>
                    <select
                      value={nwKind}
                      onChange={(e) => {
                        const next = e.target.value as "asset" | "liability";
                        setNwKind(next);
                        setNwType(next === "asset" ? "bank" : "credit_card");
                      }}
                    >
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
                      <option value="self">For me (use my profile email/phone)</option>
                      <option value="other">For someone else</option>
                    </select>
                  </label>
                  {remFor === "other" && (
                    <>
                      <label className="qa-field">
                        <span>Recipient name</span>
                        <input type="text" placeholder="Friend / client name" value={remName} onChange={(e) => setRemName(e.target.value)} />
                      </label>
                      <label className="qa-field">
                        <span>Recipient email</span>
                        <input type="email" placeholder="person@example.com" value={remEmail} onChange={(e) => setRemEmail(e.target.value)} />
                      </label>
                      <label className="qa-field">
                        <span>Phone / WhatsApp (optional)</span>
                        <input type="tel" placeholder="+91 98765 43210" value={remPhone} onChange={(e) => setRemPhone(e.target.value)} />
                      </label>
                    </>
                  )}
                </div>
              )}

              {intent !== "budget" && (
                <>
                  <button type="button" className="qa-more-toggle" onClick={() => setShowMore((m) => !m)}>
                    {showMore ? "− Hide extra options" : "+ More details (note, counterparty, fees/benchmark)"}
                  </button>
                  {showMore && (
                    <div className="qa-grid">
                      {(intent === "expense" || intent === "income" || intent === "savings") && (
                        <label className="qa-field">
                          <span>Counterparty username (optional)</span>
                          <input type="text" placeholder="For 2-party approval" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
                        </label>
                      )}
                      {intent === "loan" && (
                        <>
                          <label className="qa-field">
                            <span>Benchmark (e.g. RBI Repo / EBLR)</span>
                            <input
                              type="text"
                              list="qa-bench-list"
                              value={loanBenchmark}
                              onChange={(e) => setLoanBenchmark(e.target.value)}
                            />
                            <datalist id="qa-bench-list">
                              {benchmarkSuggestions.map((b) => (
                                <option key={b.value} value={b.value} />
                              ))}
                            </datalist>
                          </label>
                          <MoneyField
                            id="qa-loan-fee"
                            label={`Processing Fee (${currency})`}
                            value={loanProcessingFee}
                            onValueChange={setLoanProcessingFee}
                            placeholder="0"
                          />
                        </>
                      )}
                      <label className="qa-field">
                        <span>Note / context</span>
                        <input type="text" placeholder="Optional note" value={note} onChange={(e) => setNote(e.target.value)} />
                      </label>
                    </div>
                  )}
                </>
              )}

              {numAmt > 0 && intent !== "reminder" && (
                <div className="qa-impact-strip">
                  {intent === "expense" &&
                    `Impact: Reduces left-over cash by ${formatMoney(String(numAmt), currency)}${repeatMonthly && repeatMonths ? ` (Total: ${formatMoney(String(numAmt * repeatMonths), currency)} over ${repeatMonths} mo)` : ""}`}
                  {intent === "income" &&
                    `Impact: Adds +${formatMoney(String(numAmt), currency)} to your ${repeatMonthly ? "monthly" : "period"} earnings.`}
                  {intent === "savings" &&
                    `Impact: Records ${formatMoney(String(numAmt), currency)} toward savings${repeatMonthly && repeatMonths ? ` (${formatMoney(String(numAmt * repeatMonths), currency)} over ${repeatMonths} mo)` : ""}.`}
                  {intent === "loan" && (
                    loanEstimate?.emi
                      ? `Impact: ${loanDir === "borrowed" ? "Adds liability" : "Adds receivable"} of ${formatMoney(String(numOutstanding || numAmt), currency)} · Est. EMI ${formatMoney(String(Math.round(loanEstimate.emi)), currency)}/mo @ ${loanEstimate.usedRate}%${loanEstimate.isEstimated ? " (indicative)" : ""}`
                      : `Impact: ${loanDir === "borrowed" ? "Adds liability" : "Adds receivable"} of ${formatMoney(String(numOutstanding || numAmt), currency)} to Net Worth.`
                  )}
                  {intent === "networth" &&
                    `Impact: ${nwKind === "asset" ? "Increases" : "Decreases"} Net Worth by ${formatMoney(String(numAmt), currency)}.`}
                  {intent === "budget" &&
                    `Budget: Caps ${category} spending at ${formatMoney(String(numAmt), currency)} for ${budgetMonth}.`}
                  {intent === "goal" &&
                    `Goal: Tracks ${formatMoney(String(numProgress), currency)} / ${formatMoney(String(numAmt), currency)} target.`}
                </div>
              )}
            </form>
          )}
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            All numbers sync live across Overview, Reports &amp; every module.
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
