import { Suspense, lazy, useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useFeatureConfig } from "../app/FeatureConfigContext";
import { useSession } from "../app/SessionContext";
import { useI18n } from "../i18n/I18nContext";
import { DataTable } from "../components/ui/DataTable";
import { ExportButtons } from "../components/ui/ExportButtons";
import { BarChart } from "../components/ui/BarChart";
import { useCustomAlert } from "../components/ui/CustomAlertService";
import { ComboField, FormField, MoneyField } from "../components/ui/FormField";
import { LineChart, type ChartPoint, type ChartSeries } from "../components/ui/LineChart";
import { PageStatus } from "../components/ui/PageStatus";
import { AppTooltip } from "../components/ui/Tooltip";
import { useModalScrollLock } from "../components/ui/useModalScrollLock";

const QuickAddModal = lazy(() =>
  import("../components/ui/QuickAddModal").then((m) => ({ default: m.QuickAddModal })),
);
const BulkImportModal = lazy(() =>
  import("../features/transactions/BulkImportModal").then((m) => ({ default: m.BulkImportModal })),
);
import { ReportHoverButton } from "../features/complaints/ReportModal";
import { createTransaction, listTransactions } from "../features/transactions/api";
import type { TransactionRecord } from "../features/transactions/types";
import { getFinancialSummary } from "../features/reports/api";
import type { FinancialSummary, SummaryPeriod } from "../features/reports/types";
import { transactionColumns } from "../features/transactions/metadata";
import { reportPage } from "../features/reports/metadata";
import { formatMoney } from "../shared/formatters";
import { getSwr, setSwr } from "../shared/swrCache";
import {
  cashFlowHealth,
  netPositionHealth,
  savingsRateHealth,
  type HealthMeta,
} from "../shared/health";

const chartSeries: ChartSeries[] = reportPage.series.map((series) => ({ ...series }));

const extraIncomeCategories = [
  { value: "bonus", label: "Bonus" },
  { value: "freelance", label: "Freelance" },
  { value: "incentive", label: "Incentive" },
  { value: "rental-income", label: "Rental income" },
  { value: "investment-return", label: "Investment return" },
  { value: "refund", label: "Refund / Cashback" },
  { value: "other-income", label: "Other extra income" },
];

function KpiCard({
  label,
  info,
  value,
  note,
  tone = "",
  health,
  action,
}: {
  label: string;
  info?: string;
  value: string;
  note: string;
  tone?: "positive" | "negative" | "";
  health?: HealthMeta;
  action?: { label: string; onClick?: () => void; to?: string };
}) {
  const effectiveTone =
    tone ||
    (health?.tone === "safe"
      ? "positive"
      : health?.tone === "danger"
        ? "negative"
        : "");
  return (
    <article className={`ov-kpi-card${health ? ` health-card-${health.tone}` : ""}`}>
      <div className="metric-label-row">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          {label}
          {info && (
            <AppTooltip content={info} delayMs={150}>
              <button
                type="button"
                className="ov-info-dot"
                aria-label={`${label} info`}
              >
                i
              </button>
            </AppTooltip>
          )}
        </span>
        {health && (
          <span className={`health-badge health-${health.tone}`}>{health.label}</span>
        )}
      </div>
      <strong
        className={
          effectiveTone
            ? `ov-kpi-value ${effectiveTone}`
            : health?.tone === "warning"
              ? "ov-kpi-value warning"
              : "ov-kpi-value"
        }
      >
        {value}
      </strong>
      <div className="ov-kpi-foot">
        <p>{note}</p>
        {action &&
          (action.to ? (
            <Link className="ov-kpi-link" to={action.to}>
              {action.label}
            </Link>
          ) : (
            <button className="ov-kpi-link" type="button" onClick={action.onClick}>
              {action.label}
            </button>
          ))}
      </div>
    </article>
  );
}

export function DashboardPage() {
  const { user, csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const { getMeta } = useFeatureConfig();
  const { t } = useI18n();
  const meta = getMeta("overview");
  const hourNow = new Date().getHours();
  const greetingPrefix =
    hourNow < 12
      ? t("greeting.morning", "Good morning")
      : hourNow < 17
        ? t("greeting.afternoon", "Good afternoon")
        : t("greeting.evening", "Good evening");
  const firstName = (user?.display_name || t("greeting.there", "there")).split(/\s+/)[0];

  const nowLocal = new Date();
  const currentYearLocal = nowLocal.getFullYear();
  const availableYears = [2026, currentYearLocal, currentYearLocal + 1].filter(
    (y, idx, arr) => arr.indexOf(y) === idx && y >= 2026,
  ).sort((a, b) => a - b);
  if (!availableYears.includes(2028)) availableYears.push(2028);

  const defaultSummaryKey = `overview:month:${currentYearLocal}:${nowLocal.getMonth() + 1}`;
  const [period, setPeriod] = useState<SummaryPeriod>("month");
  const [selectedYear, setSelectedYear] = useState<number>(currentYearLocal);
  const [selectedMonth, setSelectedMonth] = useState<number>(nowLocal.getMonth() + 1);
  const [summary, setSummary] = useState<FinancialSummary | null>(
    () => getSwr<FinancialSummary>(defaultSummaryKey) ?? null,
  );
  const [transactions, setTransactions] = useState<TransactionRecord[]>(
    () => getSwr<TransactionRecord[]>("overview:recent_tx") ?? [],
  );
  const [loading, setLoading] = useState(() => !getSwr<FinancialSummary>(defaultSummaryKey));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extraIncomeOpen, setExtraIncomeOpen] = useState(false);
  const [extraAmount, setExtraAmount] = useState("");
  const [extraCategory, setExtraCategory] = useState("bonus");
  const [extraDescription, setExtraDescription] = useState("");
  const [extraDate, setExtraDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [savingExtra, setSavingExtra] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);

  const closeExtraIncome = useCallback(() => {
    setExtraIncomeOpen(false);
    setExtraAmount("");
    setExtraCategory("bonus");
    setExtraDescription("");
    setExtraDate(new Date().toISOString().slice(0, 10));
  }, []);
  useModalScrollLock(extraIncomeOpen, closeExtraIncome);

  const load = useCallback(
    async (
      targetPeriod: SummaryPeriod,
      targetYear: number,
      targetMonth: number,
      signal?: AbortSignal,
      silent = false,
    ) => {
      const summaryKey = `overview:${targetPeriod}:${targetYear}:${targetMonth}`;
      const cachedSummary = getSwr<FinancialSummary>(summaryKey);
      if (cachedSummary) {
        setSummary(cachedSummary);
        setLoading(false);
        setRefreshing(false);
      } else if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const [financialSummary, transactionRecords] = await Promise.all([
          getFinancialSummary(signal, targetPeriod, targetYear, targetMonth),
          listTransactions(signal),
        ]);
        const topFive = transactionRecords.slice(0, 5);
        setSummary(financialSummary);
        setTransactions(topFive);
        setSwr(summaryKey, financialSummary);
        setSwr("overview:recent_tx", topFive);
        setSwr("transactions", transactionRecords);
      } catch (requestError) {
        if (!signal?.aborted && !cachedSummary && !silent) {
          setError(
            requestError instanceof Error ? requestError.message : "Overview could not be loaded.",
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(period, selectedYear, selectedMonth, controller.signal, summary !== null);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, selectedYear, selectedMonth, load]);

  useEffect(() => {
    const onSync = () => {
      if (document.visibilityState !== "visible") return;
      void Promise.all([
        getFinancialSummary(undefined, period, selectedYear, selectedMonth),
        listTransactions(),
      ]).then(
        ([financialSummary, transactionRecords]) => {
          const summaryKey = `overview:${period}:${selectedYear}:${selectedMonth}`;
          setSwr(summaryKey, financialSummary);
          setSummary((curr) =>
            curr && JSON.stringify(curr) === JSON.stringify(financialSummary)
              ? curr
              : financialSummary,
          );
          const topFive = transactionRecords.slice(0, 5);
          setSwr("overview:recent_tx", topFive);
          setSwr("transactions", transactionRecords);
          setTransactions((curr) =>
            JSON.stringify(curr) === JSON.stringify(topFive) ? curr : topFive,
          );
        },
        () => {
          // Ignore transient background sync hiccups
        },
      );
    };

    window.addEventListener("app:sync-tick", onSync);
    return () => {
      window.removeEventListener("app:sync-tick", onSync);
    };
  }, [period, selectedYear, selectedMonth]);

  async function handleSaveExtraIncome(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const numeric = Number(extraAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      showAlert("Enter a valid positive amount for your extra income.", "warning");
      return;
    }
    if (!extraDescription.trim()) {
      showAlert("Please add a short description (e.g. Q4 Bonus).", "warning");
      return;
    }
    setSavingExtra(true);
    try {
      await createTransaction(
        {
          kind: "income",
          amount: extraAmount,
          category: extraCategory.trim() || "bonus",
          description: extraDescription.trim(),
          transaction_date: extraDate,
        },
        csrfToken,
      );
      showAlert("Extra income added successfully.", "success");
      closeExtraIncome();
      await load(period, selectedYear, selectedMonth, undefined, true);
    } catch (requestError) {
      showAlert(
        requestError instanceof Error ? requestError.message : "Could not save extra income.",
        "error",
      );
    } finally {
      setSavingExtra(false);
    }
  }

  const monthNames = [
    t("month.1", "Jan"),
    t("month.2", "Feb"),
    t("month.3", "Mar"),
    t("month.4", "Apr"),
    t("month.5", "May"),
    t("month.6", "Jun"),
    t("month.7", "Jul"),
    t("month.8", "Aug"),
    t("month.9", "Sep"),
    t("month.10", "Oct"),
    t("month.11", "Nov"),
    t("month.12", "Dec"),
  ];
  const fallbackLabel =
    period === "year"
      ? selectedYear === currentYearLocal
        ? `${selectedYear} YTD (${nowLocal.getMonth() + 1} mo)`
        : `${selectedYear}`
      : `${monthNames[selectedMonth - 1]} ${selectedYear}`;
  const isYear = period === "year";
  const periodLabel = isYear
    ? summary &&
      summary.period === "year" &&
      (summary.selected_year === undefined || summary.selected_year === selectedYear)
      ? summary.period_label || fallbackLabel
      : fallbackLabel
    : fallbackLabel;
  const periodMonths = summary?.period_months ?? (isYear ? (selectedYear === currentYearLocal ? nowLocal.getMonth() + 1 : 12) : 1);

  const baseMonthlyNum = Number(summary?.base_monthly_income ?? summary?.monthly_take_home_income ?? 0);
  const basePeriodNum = Number(
    summary?.base_period_income ?? (isYear ? baseMonthlyNum * periodMonths : baseMonthlyNum),
  );
  const additionalIncomeNum = Number(summary?.additional_income ?? 0);
  const totalIncomeNum = Number(summary?.income ?? basePeriodNum + additionalIncomeNum);
  const expensesNum = Number(summary?.expenses ?? 0);
  const leftOverNum = Number(summary?.cash_flow ?? totalIncomeNum - expensesNum);
  const savingsRateNum = Number(
    summary?.savings_rate ?? (totalIncomeNum > 0 ? ((leftOverNum / totalIncomeNum) * 100).toFixed(1) : 0),
  );

  const balanceNum = Number(summary?.balance ?? 0);
  const assetsNum = Number(summary?.assets ?? 0);
  const lentNum = Number(summary?.lent ?? 0);
  const borrowedNum = Number(summary?.borrowed ?? 0);
  const liabilitiesNum = Number(summary?.liabilities ?? 0);
  const totalOwnedNum = Number(summary?.total_owned ?? balanceNum + assetsNum + lentNum);
  const totalOwedNum = Number(summary?.total_owed ?? borrowedNum + liabilitiesNum);
  const netPositionNum = Number(summary?.net_position ?? totalOwnedNum - totalOwedNum);

  const netHealth = netPositionHealth(netPositionNum);
  const cashHealth = cashFlowHealth(leftOverNum, totalIncomeNum);
  const rateHealth = savingsRateHealth(savingsRateNum, totalIncomeNum > 0);
  const spendHealth: HealthMeta =
    expensesNum === 0
      ? { tone: "safe", label: t("overview.low", "Low") }
      : totalIncomeNum > 0 && expensesNum > totalIncomeNum
        ? { tone: "danger", label: t("overview.over", "Over") }
        : totalIncomeNum > 0 && expensesNum >= totalIncomeNum * 0.8
          ? { tone: "warning", label: t("overview.nearCap", "Near cap") }
          : { tone: "neutral", label: t("overview.tracked", "Tracked") };

  const chartPoints: ChartPoint[] = (summary?.monthly_cash_flow ?? []).map((month) => ({
    label: month.month,
    values: { income: Number(month.income), expenses: Number(month.expenses) },
  }));

  const ownedBarPct =
    totalOwnedNum + totalOwedNum > 0 ? (totalOwnedNum / (totalOwnedNum + totalOwedNum)) * 100 : 50;

  const isInitialLoading = loading && !summary;
  const zeroMoney = formatMoney("0");

  return (
    <>
      {/* Calm personal greeting banner */}
      <section className="ov-greeting-strip" aria-label="Welcome">
        <div className="ov-greeting-copy">
          <strong>{greetingPrefix}, {firstName}</strong>
          <span>{periodLabel} · {t("greeting.subtitle", "Calm snapshot of your income, spend & everyday tools.")}</span>
        </div>
      </section>

      {/* 1. Compact Header Row + Period & Calendar Switcher */}
      <section className="overview-header ov-top-bar">
        <div className="ov-title-row">
          <h1>{t("nav.overview", String(meta.display_name || "Overview"))}</h1>
          <span className="ov-period-pill">{periodLabel}</span>
        </div>

        <div className="ov-top-controls">
          <div className="ov-date-toolbar" role="group" aria-label="Select period, month and year">
            <div className="ov-calendar-controls" role="group" aria-label="Select month and year">
              {period === "month" && (
                <select
                  className="ov-cal-select is-month"
                  aria-label="Select month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                >
                  {monthNames.map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
              )}
              <select
                className="ov-cal-select is-year"
                aria-label="Select year"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
              >
                {(summary?.available_years?.length ? summary.available_years : availableYears).map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
            <div className="ov-period-switch ov-period-compact" role="group" aria-label="Overview period">
              <button
                type="button"
                className={`ov-period-btn${period === "month" ? " active" : ""}`}
                aria-pressed={period === "month"}
                aria-label="Monthly"
                title="Monthly view"
                onClick={() => setPeriod("month")}
              >
                M
              </button>
              <button
                type="button"
                className={`ov-period-btn${period === "year" ? " active" : ""}`}
                aria-pressed={period === "year"}
                aria-label="Yearly"
                title="Yearly view"
                onClick={() => setPeriod("year")}
              >
                Y
              </button>
            </div>
          </div>
          <div className="overview-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={() => setExtraIncomeOpen(true)}
            >
              <span aria-hidden="true">+</span> {t("overview.extraIncome", "Extra income")}
            </button>
            <Link className="secondary-button" to="/reports">{t("overview.reports", "Reports")}</Link>
            <button
              className="primary-button ov-primary-add-btn"
              type="button"
              onClick={() => setQuickAddOpen(true)}
            >
              <span aria-hidden="true">+</span> {t("nav.add", "Add")}
            </button>
          </div>
        </div>
      </section>

      <PageStatus loading={false} error={error} onRetry={() => void load(period, selectedYear, selectedMonth)} />

      <div className={`ov-flow${isInitialLoading ? " is-initial-loading" : ""}${refreshing ? " is-refreshing" : ""}`}>
        {(isInitialLoading || refreshing) && !error && (
          <div className="ov-sync-pill" role="status" aria-live="polite">
            <span className="ov-sync-dot" aria-hidden="true" />
            <span>
              {isInitialLoading
                ? t("overview.syncing", "Syncing your latest numbers…")
                : t("overview.updatingPeriod", "Updating period…")}
            </span>
          </div>
        )}

        {/* First-time user quick-start checklist (wait until real data loads so existing users never see a flash) */}
        {summary &&
          !error &&
          !guideDismissed &&
          (baseMonthlyNum === 0 ||
            (balanceNum === 0 &&
              assetsNum === 0 &&
              borrowedNum === 0 &&
              lentNum === 0 &&
              transactions.length === 0)) && (
              <section className="panel ov-onboarding-card" aria-label="Getting started">
                <div className="ov-onboarding-head">
                  <div>
                    <strong>{t("overview.quickStartTitle", "Quick start — set up your workspace in 60 seconds")}</strong>
                    <p>{t("overview.quickStartDesc", "Complete these 3 steps so your charts, cash flow & AI insights come alive.")}</p>
                  </div>
                  <button
                    className="icon-close-button"
                    type="button"
                    aria-label="Dismiss quick start"
                    onClick={() => setGuideDismissed(true)}
                  >
                    ×
                  </button>
                </div>
                <div className="ov-onboarding-steps">
                  <Link className={`ov-onboarding-step${baseMonthlyNum > 0 ? " is-done" : ""}`} to="/settings">
                    <span aria-hidden="true">{baseMonthlyNum > 0 ? "✓" : "1"}</span>
                    <div>
                      <strong>{t("overview.stepPay", "Set monthly pay")}</strong>
                      <small>{t("overview.stepPayDesc", "Carries forward every month automatically")}</small>
                    </div>
                  </Link>
                  <Link className={`ov-onboarding-step${balanceNum > 0 || assetsNum > 0 ? " is-done" : ""}`} to="/finance">
                    <span aria-hidden="true">{balanceNum > 0 || assetsNum > 0 ? "✓" : "2"}</span>
                    <div>
                      <strong>{t("overview.stepAsset", "Add bank balance or asset")}</strong>
                      <small>{t("overview.stepAssetDesc", "Calculates your real net worth")}</small>
                    </div>
                  </Link>
                  <Link className={`ov-onboarding-step${transactions.length > 0 || borrowedNum > 0 || lentNum > 0 ? " is-done" : ""}`} to="/loans">
                    <span aria-hidden="true">{transactions.length > 0 || borrowedNum > 0 || lentNum > 0 ? "✓" : "3"}</span>
                    <div>
                      <strong>{t("overview.stepLoan", "Record a loan or transaction")}</strong>
                      <small>{t("overview.stepLoanDesc", "Track EMIs, bills & savings rate")}</small>
                    </div>
                  </Link>
                </div>
              </section>
            )}
          {/* 2. PRIORITY #1 — Cash Flow KPIs strictly for the selected period */}
          <section className="overview-section ov-kpi-section" aria-label={isYear ? "Yearly cash flow" : "Monthly cash flow"}>
            <div className="ov-kpi-grid">
              <KpiCard
                label={isYear ? t("overview.yearlyRegularPay", "Regular income (YTD)") : t("overview.monthlyRegularPay", "Monthly regular pay")}
                info="Your recurring take-home salary saved under Profile → Personal details. Update it anytime when your pay changes."
                value={formatMoney(String(basePeriodNum))}
                note={
                  isInitialLoading
                    ? t("overview.loadingBaseline", "Loading your salary baseline…")
                    : baseMonthlyNum > 0
                      ? isYear
                        ? `${formatMoney(String(baseMonthlyNum))}/mo × ${periodMonths} mo`
                        : t("overview.recurringProfile", "Recurring from your profile pay")
                      : t("overview.notSetYet", "Not set yet in Profile")
                }
                tone={isInitialLoading ? "" : baseMonthlyNum > 0 ? "positive" : ""}
                health={
                  isInitialLoading
                    ? undefined
                    : baseMonthlyNum > 0
                      ? { tone: "safe", label: t("overview.active", "Active") }
                      : { tone: "warning", label: t("overview.setPay", "Set pay") }
                }
                action={{ label: t("overview.updatePay", "Update pay →"), to: "/settings" }}
              />
              <KpiCard
                label={isYear ? t("overview.extraSourcesYtd", "Extra sources (YTD)") : t("overview.extraIncomeSources", "Extra income sources")}
                info="Bonuses, freelance earnings, dividends, or side income added using '+ Extra income' for this period."
                value={formatMoney(String(additionalIncomeNum))}
                note={
                  isInitialLoading
                    ? t("overview.checkingExtra", "Checking extra income…")
                    : additionalIncomeNum > 0
                      ? isYear
                        ? t("overview.extraYearNote", "Bonuses, freelance & one-time inflows this year")
                        : t("overview.extraMonthNote", "Bonuses, freelance & side income this month")
                      : t("overview.noExtraIncome", "No extra income recorded this period")
                }
                tone={isInitialLoading ? "" : additionalIncomeNum > 0 ? "positive" : ""}
                health={
                  isInitialLoading
                    ? undefined
                    : additionalIncomeNum > 0
                      ? { tone: "safe", label: t("overview.bonus", "Bonus") }
                      : { tone: "neutral", label: t("overview.optional", "Optional") }
                }
                action={{ label: t("overview.addExtra", "+ Add extra"), onClick: () => setExtraIncomeOpen(true) }}
              />
              <KpiCard
                label={isYear ? t("overview.totalSpentYtd", "Total spent (YTD)") : t("overview.expensesRecorded", "Expenses recorded")}
                info="All active expenses plus recurring monthly items. Unchecked or skipped flexible items (like a gold loan) are excluded."
                value={formatMoney(String(expensesNum))}
                note={
                  isInitialLoading
                    ? t("overview.calculatingSpend", "Calculating recorded spend…")
                    : totalIncomeNum > 0
                      ? t("overview.pctOfIncome", "{pct}% of total income", {
                          pct: Math.round((expensesNum / totalIncomeNum) * 100),
                        })
                      : t("overview.recordedMonthlySub", `Recorded expenses this ${isYear ? "year" : "month"}`)
                }
                tone={isInitialLoading ? "" : "negative"}
                health={isInitialLoading ? undefined : spendHealth}
                action={{ label: t("overview.viewSpend", "View spend →"), to: "/transactions" }}
              />
              <KpiCard
                label={isYear ? t("overview.leftOverYear", "Left over (YTD)") : t("overview.leftOverMonth", "Left over this month")}
                info="Total income minus recorded expenses for this period. Aim for 20%+ savings rate for a healthy buffer."
                value={formatMoney(String(leftOverNum))}
                note={
                  isInitialLoading
                    ? t("overview.calculatingRate", "Calculating savings rate…")
                    : t("overview.savingsRateNote", "Savings rate: {pct}% (target 20%+)", {
                        pct: savingsRateNum.toFixed(1),
                      })
                }
                health={
                  isInitialLoading
                    ? undefined
                    : totalIncomeNum > 0
                      ? {
                          ...cashHealth,
                          label: cashHealth.tone === "safe" ? t("overview.healthy", cashHealth.label) : cashHealth.tone === "danger" ? t("overview.deficit", cashHealth.label) : cashHealth.label,
                        }
                      : rateHealth
                }
              />
            </div>
          </section>

          {/* Explore Finubria Ecosystem Band (calm horizontal carousel on mobile, 6-up grid on desktop) */}
          <section className="ov-explore-band" aria-label="Explore Finubria tools">
            <div className="ov-explore-head">
              <div>
                <h2 style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {t("overview.exploreTitle", "Explore your money tools")}
                  <AppTooltip content="Quick shortcuts to split bills, verify cash agreements, write notes, calculate EMI/GST, import PDFs, track reminders, and read tax/RBI pulse blogs." delayMs={150}>
                    <button type="button" className="ov-info-dot" aria-label="About money tools">i</button>
                  </AppTooltip>
                </h2>
                <p>{t("overview.exploreSub", "Everyday shortcuts, all in one calm place")}</p>
              </div>
            </div>
            <div className="ov-explore-grid">
              <Link className="ov-explore-card" to="/split">
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-mint" aria-hidden="true">⇄</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("overview.toolSplit", "Split")}</strong>
                  <small>{t("overview.toolSplitDesc", "Shared bills")}</small>
                </div>
              </Link>
              <Link className="ov-explore-card" to="/agreements">
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-sky" aria-hidden="true">🤝</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("overview.toolAgreements", "Agreements")}</strong>
                  <small>{t("overview.toolAgreementsDesc", "Mutual sign-off")}</small>
                </div>
              </Link>
              <Link className="ov-explore-card" to="/notes">
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-amber" aria-hidden="true">📝</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("notes.title", "Notes")}</strong>
                  <small>{t("overview.toolNotesDesc", "Unlimited text")}</small>
                </div>
              </Link>
              <button
                type="button"
                className="ov-explore-card"
                onClick={() => window.dispatchEvent(new CustomEvent("app:open-calculator"))}
              >
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-sky" aria-hidden="true">🧮</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("overview.toolEmi", "EMI & Return")}</strong>
                  <small>{t("overview.toolEmiDesc", "Pay or earn")}</small>
                </div>
              </button>
              <button
                type="button"
                className="ov-explore-card"
                onClick={() => setBulkImportOpen(true)}
              >
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-mint" aria-hidden="true">📄</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("overview.toolBulk", "Bulk Import")}</strong>
                  <small>{t("overview.toolBulkDesc", "PDF, Excel, CSV")}</small>
                </div>
              </button>
              <Link className="ov-explore-card" to="/reminders">
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-rose" aria-hidden="true">◷</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("nav.item.reminders", "Reminders")}</strong>
                  <small>{t("overview.toolRemindersDesc", "Dues & alerts")}</small>
                </div>
              </Link>
              <Link className="ov-explore-card" to="/loans">
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-teal" aria-hidden="true">▤</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("nav.item.loans", "Loans")}</strong>
                  <small>{t("overview.toolLoansDesc", "EMIs & lent")}</small>
                </div>
              </Link>
              <Link className="ov-explore-card" to="/blogs">
                <div className="ov-explore-icon-row">
                  <span className="ov-explore-icon tone-violet" aria-hidden="true">📰</span>
                  <span className="ov-explore-arrow" aria-hidden="true">›</span>
                </div>
                <div className="ov-explore-copy">
                  <strong>{t("overview.toolBlogs", "Pulse Blogs")}</strong>
                  <small>{t("overview.toolBlogsDesc", "Tax, GST, RBI")}</small>
                </div>
              </Link>
            </div>
          </section>

          {/* 3. Charts strictly matching selected period (dedicated chart loaders keep layout steady) */}
          <div className="overview-chart-grid overview-primary-charts">
            <LineChart
              title={isYear ? `${t("overview.cashFlow", "Cash flow")} (${t("overview.yearly", "Yearly")})` : t("overview.cashFlow", reportPage.chartTitle)}
              description={
                isYear
                  ? `Monthly income and expenses for ${periodLabel}.`
                  : t("overview.cashFlowSub", reportPage.chartDescription)
              }
              points={chartPoints}
              series={chartSeries}
              loading={isInitialLoading}
              emptyDescription={reportPage.emptyChartDescription}
            />
            <BarChart
              title={t("overview.whereSpendingWent", "Where spending went")}
              description={
                isYear
                  ? t("overview.recordedYearlySub", "Recorded expenses by category for {period}.", { period: periodLabel })
                  : t("overview.recordedMonthlySub", "Recorded expenses by category this month.")
              }
              items={(summary?.category_breakdown ?? []).map((item) => ({
                label: item.category,
                value: item.amount,
              }))}
              loading={isInitialLoading}
              emptyDescription="Expense categories will appear here as you record spending."
            />
          </div>

          {/* 4. Clearly separated All-Time Net Worth Balance Sheet */}
          <section className="ov-networth-panel reportable-card" aria-labelledby="networth-heading">
            <ReportHoverButton
              targetType="calculation"
              targetDisplayId="NET_POSITION"
              defaultCategory="calculation_error"
              defaultSubject="Question about Net Worth calculation"
              label="Report calculation discrepancy"
            />
            <div className="ov-nw-header">
              <div className="ov-nw-title-row">
                <h2 id="networth-heading" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {t("overview.netWorth", "Net Worth")}
                  <AppTooltip content="All-time balance sheet: everything you own (bank balances, assets, money lent) minus everything you owe (loans borrowed & liabilities). Update via Personal Finance or Loans." delayMs={150}>
                    <button type="button" className="ov-info-dot" aria-label="About Net Worth">i</button>
                  </AppTooltip>
                </h2>
                <span className="ov-period-pill">{t("overview.allTime", "All-time")}</span>
              </div>
              <div className={`ov-nw-total tone-${isInitialLoading ? "neutral" : netHealth.tone}`}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <span>{t("overview.netWorth", "Net Worth")}</span>
                  {!isInitialLoading && (
                    <span className={`health-badge health-${netHealth.tone}`}>{netHealth.label}</span>
                  )}
                </div>
                <strong>{formatMoney(String(netPositionNum))}</strong>
              </div>
            </div>

            <div className="ov-nw-ratio-bar" aria-hidden="true">
              <span className="ov-nw-ratio-own" style={{ width: `${Math.max(4, Math.min(96, ownedBarPct))}%` }} />
            </div>

            <div className="ov-nw-columns">
              <div className="ov-nw-col is-owned">
                <div className="ov-nw-col-head">
                  <strong>{t("overview.whatYouOwn", "What you own")}</strong>
                  <span className="amount-safe">{formatMoney(String(totalOwnedNum))}</span>
                </div>
                <div className="ov-nw-row">
                  <span>{t("overview.bankCash", "Bank & cash accounts")}</span>
                  <strong>{summary ? formatMoney(summary.balance) : zeroMoney}</strong>
                </div>
                <div className="ov-nw-row">
                  <span>{t("overview.assetsInvestments", "Assets & investments")}</span>
                  <strong>{summary ? formatMoney(summary.assets) : zeroMoney}</strong>
                </div>
                <div className="ov-nw-row">
                  <span>{t("overview.loansLent", "Loans owed to you (Lent)")}</span>
                  <strong>{summary ? formatMoney(summary.lent) : zeroMoney}</strong>
                </div>
                <Link className="text-link ov-nw-link" to="/finance">
                  {t("overview.manageAssets", "Manage accounts & assets →")}
                </Link>
              </div>

              <div className="ov-nw-col is-owed">
                <div className="ov-nw-col-head">
                  <strong>{t("overview.whatYouOwe", "What you owe")}</strong>
                  <span className="amount-danger">{formatMoney(String(totalOwedNum))}</span>
                </div>
                <div className="ov-nw-row">
                  <span>{t("overview.loansBorrowed", "Loans you owe (Borrowed)")}</span>
                  <strong>{summary ? formatMoney(summary.borrowed) : zeroMoney}</strong>
                </div>
                <div className="ov-nw-row">
                  <span>{t("overview.otherLiabilities", "Other liabilities")}</span>
                  <strong>{summary ? formatMoney(summary.liabilities) : zeroMoney}</strong>
                </div>
                <div className="ov-nw-row ov-nw-note-row">
                  <span>Formula: Owned − Owed = Net Worth</span>
                </div>
                <Link className="text-link ov-nw-link" to="/loans">
                  Manage loans &amp; EMIs →
                </Link>
              </div>
            </div>

            <div className="ov-profile-strip">
              <span>
                <strong>Profile salary baseline:</strong>{" "}
                Annual gross {!summary ? zeroMoney : summary.annual_gross_income == null ? "not set" : formatMoney(summary.annual_gross_income)} · Monthly take-home{" "}
                {!summary ? zeroMoney : summary.monthly_take_home_income == null ? "not set" : formatMoney(summary.monthly_take_home_income)}
              </span>
              <Link className="text-link" to="/settings">Update monthly pay →</Link>
            </div>
          </section>
      </div>

      {/* 5. Recent Transactions */}
      <section className="panel transactions-panel overview-transactions">
        <div className="panel-heading data-panel-heading">
          <div>
            <h2>{t("overview.recentTransactions", "Recent transactions")}</h2>
            <p>Your latest recorded financial activity.</p>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <ExportButtons
              filename={`finubria-overview-${period}`}
              title={`Finubria Overview (${periodLabel})`}
              subtitle={`Net Worth: ${summary ? formatMoney(String(netPositionNum)) : "—"}`}
              columns={[
                { header: "Date", value: (t) => t.transaction_date },
                { header: "Ref", value: (t) => t.display_id || t.id.slice(0, 8) },
                { header: "Type", value: (t) => t.kind },
                { header: "Category", value: (t) => t.category },
                { header: "Description", value: (t) => t.description },
                { header: "Amount", value: (t) => formatMoney(t.amount) },
              ]}
              rows={transactions}
            />
            <Link className="text-link" to="/transactions">View all <span aria-hidden="true">→</span></Link>
          </div>
        </div>
        {error ? null : loading && transactions.length === 0 ? (
          <div className="ov-table-skeleton" role="status" aria-live="polite" aria-label="Loading recent transactions">
            {[0, 1, 2].map((idx) => (
              <div className="ov-table-skel-row" key={idx} aria-hidden="true">
                <span className="ov-shimmer" />
                <span className="ov-shimmer" style={{ width: `${idx === 1 ? 65 : 82}%` }} />
                <span className="ov-shimmer" />
              </div>
            ))}
          </div>
        ) : (
          <DataTable
            columns={transactionColumns}
            rows={transactions}
            getRowKey={(transaction) => transaction.id}
            emptyTitle="No activity yet"
            emptyDescription="Your transactions will appear here as you record them."
          />
        )}
      </section>

      {extraIncomeOpen && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Add extra income"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeExtraIncome();
          }}
        >
          <div className="ds-modal">
            <div className="ds-modal-header">
              <h2>Add extra income</h2>
              <button
                className="icon-close-button"
                type="button"
                onClick={closeExtraIncome}
                aria-label="Close dialog"
                title="Close"
              >
                ×
              </button>
            </div>
            <form className="ds-modal-form" onSubmit={(event) => void handleSaveExtraIncome(event)}>
              <div className="ds-modal-body" style={{ display: "grid", gap: 12 }}>
                <p className="approval-meta">
                  Record a bonus, freelance payout, incentive, or any one-time income on top of your recurring monthly pay. To permanently change your regular salary (e.g. after a promotion), update <strong>Monthly take-home pay</strong> in Profile.
                </p>
                <MoneyField
                  id="extra-income-amount"
                  label="Extra income amount (INR)"
                  placeholder="15,000"
                  value={extraAmount}
                  onValueChange={setExtraAmount}
                  required
                />
                <ComboField
                  id="extra-income-category"
                  label="Source / Category"
                  suggestions={extraIncomeCategories}
                  value={extraCategory}
                  maxLength={64}
                  placeholder="e.g. bonus, freelance, incentive"
                  onChange={setExtraCategory}
                  required
                />
                <FormField
                  id="extra-income-description"
                  label="Description"
                  placeholder="e.g. Q4 Performance Bonus"
                  maxLength={240}
                  value={extraDescription}
                  onChange={(event) => setExtraDescription(event.target.value)}
                  required
                />
                <FormField
                  id="extra-income-date"
                  label="Date received"
                  type="date"
                  value={extraDate}
                  onChange={(event) => setExtraDate(event.target.value)}
                  required
                />
              </div>
              <div className="ds-modal-footer">
                <button className="secondary-button" type="button" onClick={closeExtraIncome}>
                  Cancel
                </button>
                <button
                  className="primary-button"
                  type="submit"
                  disabled={savingExtra || !extraAmount || !extraDescription.trim()}
                >
                  {savingExtra ? "Saving…" : "Add extra income"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <Suspense fallback={null}>
        {quickAddOpen && (
          <QuickAddModal
            open={quickAddOpen}
            onClose={() => setQuickAddOpen(false)}
            onOpenBulkImport={() => setBulkImportOpen(true)}
          />
        )}
        {bulkImportOpen && (
          <BulkImportModal
            open={bulkImportOpen}
            onClose={() => setBulkImportOpen(false)}
            onImported={() => void load(period, selectedYear, selectedMonth, undefined, true)}
          />
        )}
      </Suspense>
    </>
  );
}
