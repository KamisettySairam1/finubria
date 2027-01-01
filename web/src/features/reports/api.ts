import { apiRequest } from "../../shared/api";
import type { FinancialSummary, SummaryPeriod } from "./types";

export function getFinancialSummary(
  signal?: AbortSignal,
  period: SummaryPeriod = "month",
  year?: number,
  month?: number,
): Promise<FinancialSummary> {
  const params = new URLSearchParams();
  params.set("period", period);
  if (year) params.set("year", String(year));
  if (period === "month" && month) params.set("month", String(month));
  return apiRequest<FinancialSummary>(`/reports/summary/?${params.toString()}`, { signal });
}
