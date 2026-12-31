import { apiRequest, fetchAllPages } from "../../shared/api";
import { getAuthHeader } from "../../shared/authToken";
import type { LifecyclePatch } from "../../shared/lifecycle";
import type {
  CounterpartyOption,
  FinanceAccountInput,
  FinanceAccountRecord,
  TransactionApprovalEvent,
  TransactionInput,
  TransactionRecord,
} from "./types";

export async function listTransactions(
  signal?: AbortSignal,
): Promise<TransactionRecord[]> {
  return fetchAllPages<TransactionRecord>("/finance/transactions/", signal);
}

export function createTransaction(
  input: TransactionInput,
  csrfToken: string,
): Promise<TransactionRecord> {
  return apiRequest<TransactionRecord>("/finance/transactions/", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function updateTransaction(
  id: string,
  input: Partial<TransactionInput & LifecyclePatch>,
  csrfToken: string,
): Promise<TransactionRecord> {
  return apiRequest<TransactionRecord>(`/finance/transactions/${id}/`, {
    method: "PATCH",
    body: input,
    csrfToken,
  });
}

export function updateAccount(
  id: string,
  input: Partial<FinanceAccountInput & LifecyclePatch>,
  csrfToken: string,
): Promise<FinanceAccountRecord> {
  return apiRequest<FinanceAccountRecord>(`/finance/accounts/${id}/`, {
    method: "PATCH",
    body: input,
    csrfToken,
  });
}

export function deleteTransaction(
  id: string,
  csrfToken: string,
): Promise<void> {
  return apiRequest<void>(`/finance/transactions/${id}/`, {
    method: "DELETE",
    csrfToken,
  });
}

export async function listAccounts(
  signal?: AbortSignal,
): Promise<FinanceAccountRecord[]> {
  return fetchAllPages<FinanceAccountRecord>("/finance/accounts/", signal);
}

export function createAccount(
  input: FinanceAccountInput,
  csrfToken: string,
): Promise<FinanceAccountRecord> {
  return apiRequest<FinanceAccountRecord>("/finance/accounts/", {
    method: "POST",
    body: input,
    csrfToken,
  });
}

export function decideTransaction(
  id: string,
  payload: { decision: "approved" | "rejected"; comment: string },
  csrfToken: string,
): Promise<TransactionRecord> {
  return apiRequest<TransactionRecord>(`/finance/transactions/${id}/decision/`, {
    method: "POST",
    body: payload,
    csrfToken,
  });
}

export function getTransactionReceipt(
  id: string,
  signal?: AbortSignal,
): Promise<{ has_receipt: boolean; data_url: string | null; mime?: string; filename?: string }> {
  return apiRequest(`/finance/transactions/${id}/receipt/`, { signal });
}

export function getTransactionApprovalHistory(
  id: string,
  signal?: AbortSignal,
): Promise<TransactionApprovalEvent[]> {
  return apiRequest<TransactionApprovalEvent[]>(
    `/finance/transactions/${id}/approval-history/`,
    { signal },
  );
}

export function searchCounterparties(
  query: string,
  signal?: AbortSignal,
): Promise<CounterpartyOption[]> {
  return apiRequest<CounterpartyOption[]>(
    `/finance/users/search/?q=${encodeURIComponent(query)}`,
    { signal },
  );
}

export type ImportPreviewRow = {
  row_number: number;
  include: boolean;
  status: "valid" | "warning" | "error";
  is_duplicate: boolean;
  errors: string[];
  warnings: string[];
  transaction_date: string;
  kind: TransactionInput["kind"];
  amount: string;
  category: string;
  description: string;
  frequency: NonNullable<TransactionInput["frequency"]>;
  recurring_months: number | null;
  currency: string;
};

export type ImportPreviewResponse = {
  source_type: "csv" | "xlsx" | "pdf";
  filename: string;
  total_rows: number;
  valid_count: number;
  error_count: number;
  duplicate_count: number;
  parser_note: string;
  rows: ImportPreviewRow[];
};

export async function downloadImportTemplate(format: "csv" | "xlsx"): Promise<void> {
  const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "");
  const response = await fetch(
    `${apiBase}/finance/transactions/import/template/?format=${format}`,
    { credentials: "include", headers: getAuthHeader() },
  );
  if (!response.ok) {
    throw new Error("Could not download template.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `finubria-transactions-template.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function previewTransactionImport(
  file: File,
  csrfToken: string,
): Promise<ImportPreviewResponse> {
  const apiBase = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/$/, "");
  const body = new FormData();
  body.append("file", file);
  const response = await fetch(`${apiBase}/finance/transactions/import/preview/`, {
    method: "POST",
    credentials: "include",
    headers: {
      ...getAuthHeader(),
      ...(csrfToken ? { "X-CSRFToken": csrfToken } : {}),
    },
    body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "Could not read file.");
  }
  return data as ImportPreviewResponse;
}

export function commitTransactionImport(
  rows: Array<{
    transaction_date: string;
    kind: string;
    amount: string;
    category: string;
    description: string;
    frequency: string;
    recurring_months: number | null;
  }>,
  csrfToken: string,
): Promise<{
  created_count: number;
  skipped_count: number;
  created_transactions: TransactionRecord[];
}> {
  return apiRequest("/finance/transactions/import/commit/", {
    method: "POST",
    body: { rows },
    csrfToken,
  });
}
