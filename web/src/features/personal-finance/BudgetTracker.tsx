import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../../i18n/I18nContext";
import { apiRequest } from "../../shared/api";
import { formatMoney } from "../../shared/formatters";
import { getSwr, setSwr } from "../../shared/swrCache";

type BudgetCategoryProgress = {
  id: string;
  category: string;
  limit_amount: string;
  spent_amount: string;
  remaining_amount: string;
  usage_pct: number;
  status: "on_track" | "watch" | "over_budget";
  guidance: string;
};

type BudgetProgressResponse = {
  year: number;
  month: number;
  year_month: string;
  period_label: string;
  monthly_salary: string;
  allocated_total: string;
  unallocated_salary: string;
  budgeted_spent_total: string;
  unbudgeted_spent_total: string;
  total_spent: string;
  remaining_budget: string;
  overall_usage_pct: number;
  month_pace_pct: number;
  direction: "not_set" | "on_track" | "watch" | "over_budget";
  direction_label: string;
  categories: BudgetCategoryProgress[];
  unbudgeted: Array<{ category: string; spent_amount: string }>;
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function BudgetTracker({ refreshSignal }: { refreshSignal?: number }) {
  const { t } = useI18n();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const cacheKey = `budget:progress:${year}:${month}`;
  const [data, setData] = useState<BudgetProgressResponse | null>(
    () => getSwr<BudgetProgressResponse>(cacheKey) ?? null,
  );
  const [loading, setLoading] = useState(() => !getSwr<BudgetProgressResponse>(cacheKey));
  const [animated, setAnimated] = useState(() => Boolean(getSwr<BudgetProgressResponse>(cacheKey)));

  const load = useCallback(async (signal?: AbortSignal) => {
    const key = `budget:progress:${year}:${month}`;
    const cached = getSwr<BudgetProgressResponse>(key);
    if (cached) {
      setData(cached);
      setLoading(false);
      setAnimated(true);
    } else {
      setLoading(true);
      setAnimated(false);
    }
    try {
      const res = await apiRequest<BudgetProgressResponse>(
        `/finance/budgets/progress/?year=${year}&month=${month}`,
        { signal },
      );
      setData(res);
      setSwr(key, res);
      // Trigger smooth 0% -> target% GPU width transition on next frame
      requestAnimationFrame(() => requestAnimationFrame(() => setAnimated(true)));
    } catch {
      // Keep calm empty or cached state on error
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, refreshSignal]);

  const salaryNum = Number(data?.monthly_salary ?? 0);
  const allocNum = Number(data?.allocated_total ?? 0);
  const allocPct = salaryNum > 0 ? Math.min(100, (allocNum / salaryNum) * 100) : 0;
  const years = [2026, now.getFullYear(), now.getFullYear() + 1]
    .filter((y, i, a) => a.indexOf(y) === i && y >= 2026)
    .sort((a, b) => a - b);

  return (
    <section className="panel bgt-card" aria-label="Monthly salary budget tracker">
      <div className="bgt-header">
        <div>
          <p className="eyebrow" style={{ margin: 0 }}>{t("budget.eyebrow", "SALARY BUDGET PLAN")}</p>
          <h2 style={{ margin: "4px 0 2px" }}>
            {t("budget.paceTitle", "Budget pace")} · {t(`month.${month}`, MONTH_NAMES[month - 1])} {year}
          </h2>
          <p className="approval-meta" style={{ margin: 0 }}>
            {t("budget.subtitle", "Segregate your monthly salary into categories and see immediately if your spending is on track.")}
          </p>
        </div>
        <div className="ov-calendar-controls">
          <select
            className="ov-cal-select is-month"
            aria-label="Budget month"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            {MONTH_NAMES.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {t(`month.${idx + 1}`, m)}
              </option>
            ))}
          </select>
          <select
            className="ov-cal-select is-year"
            aria-label="Budget year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && !data ? (
        <div className="bgt-loading">
          <div className="ov-shimmer" style={{ height: 18, width: "60%" }} />
          <div className="ov-shimmer" style={{ height: 14, width: "100%" }} />
          <div className="ov-shimmer" style={{ height: 54, width: "100%" }} />
        </div>
      ) : data ? (
        <>
          <div className={`bgt-direction-banner is-${data.direction}`}>
            <span className="bgt-dir-icon" aria-hidden="true">
              {data.direction === "on_track"
                ? "✓"
                : data.direction === "watch"
                  ? "!"
                  : data.direction === "over_budget"
                    ? "▲"
                    : "✦"}
            </span>
            <div style={{ flex: 1 }}>
              <strong>
                {data.direction === "on_track"
                  ? t("budget.dirOnTrack", data.direction_label)
                  : data.direction === "watch"
                    ? t("budget.dirWatch", data.direction_label)
                    : data.direction === "over_budget"
                      ? t("budget.dirOver", data.direction_label)
                      : t("budget.dirNotSet", data.direction_label)}
              </strong>
              <small>
                {data.categories.length > 0
                  ? `${t("budget.spent", "{amount} spent", { amount: formatMoney(data.budgeted_spent_total) })} ${t("budget.ofLimit", "of {amount}", { amount: formatMoney(data.allocated_total) })} (${data.overall_usage_pct}%) · ${data.month_pace_pct}%`
                  : t("budget.addHint", "Add category budgets below (e.g. Food ₹10,000, Clothes ₹5,000) to activate live pace tracking.")}
              </small>
            </div>
          </div>

          {salaryNum > 0 && (
            <div className="bgt-salary-box">
              <div className="bgt-salary-top">
                <span>{t("budget.salaryAllocated", "Monthly salary allocated")}</span>
                <strong>
                  {formatMoney(data.allocated_total)} / {formatMoney(data.monthly_salary)}
                </strong>
              </div>
              <div className="bgt-track is-lg" aria-label="Salary allocation progress">
                <span
                  className={`bgt-fill ${allocNum > salaryNum ? "is-over" : "is-salary"}`}
                  style={{ width: `${animated ? allocPct : 0}%` }}
                />
              </div>
              <div className="bgt-salary-foot">
                <span>
                  {Number(data.unallocated_salary) >= 0
                    ? t("budget.leftUnallocated", "{amount} left unallocated for savings or buffer", {
                        amount: formatMoney(data.unallocated_salary),
                      })
                    : t("budget.overAllocated", "Over-allocated salary by {amount}", {
                        amount: formatMoney(String(Math.abs(Number(data.unallocated_salary)))),
                      })}
                </span>
                <span>{t("budget.planned", "{pct}% planned", { pct: Math.round(allocPct) })}</span>
              </div>
            </div>
          )}

          {data.categories.length > 0 && (
            <div className="bgt-cat-grid">
              {data.categories.map((cat) => {
                const fillPct = Math.min(100, Math.max(0, cat.usage_pct));
                const toneClass =
                  cat.status === "over_budget"
                    ? "is-over"
                    : cat.status === "watch"
                      ? "is-watch"
                      : "is-ok";
                return (
                  <article className={`bgt-cat-card ${toneClass}`} key={cat.id}>
                    <div className="bgt-cat-top">
                      <strong>{cat.category}</strong>
                      <span className={`bgt-pill ${toneClass}`}>
                        {cat.status === "over_budget"
                          ? t("budget.statusOver", "Over budget")
                          : cat.status === "watch"
                            ? t("budget.statusWatch", "Watch pace")
                            : t("budget.statusOnTrack", "On track")}
                      </span>
                    </div>
                    <div className="bgt-cat-nums">
                      <span>{t("budget.spent", "{amount} spent", { amount: formatMoney(cat.spent_amount) })}</span>
                      <strong>{t("budget.ofLimit", "of {amount}", { amount: formatMoney(cat.limit_amount) })}</strong>
                    </div>
                    <div className="bgt-track" role="progressbar" aria-valuenow={Math.round(cat.usage_pct)} aria-valuemin={0} aria-valuemax={100}>
                      <span
                        className={`bgt-fill ${toneClass}`}
                        style={{ width: `${animated ? fillPct : 0}%` }}
                      />
                      {data.month_pace_pct > 0 && data.month_pace_pct < 100 && (
                        <span
                          className="bgt-pace-tick"
                          style={{ left: `${data.month_pace_pct}%` }}
                          title={`Month progress: ${data.month_pace_pct}%`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <small className="bgt-cat-guidance">{cat.guidance}</small>
                  </article>
                );
              })}
            </div>
          )}

          {data.unbudgeted.length > 0 && (
            <div className="bgt-unbudgeted">
              <strong>{t("budget.unbudgetedTitle", "Spending without a budget cap:")}</strong>
              <div className="bgt-chip-row">
                {data.unbudgeted.map((u) => (
                  <span className="bgt-unbud-chip" key={u.category}>
                    {u.category}: {formatMoney(u.spent_amount)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
