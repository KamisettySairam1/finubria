import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../../app/SessionContext";
import { useCustomAlert } from "../../components/ui/CustomAlertService";
import { useModalScrollLock } from "../../components/ui/useModalScrollLock";
import { useI18n } from "../../i18n/I18nContext";
import { formatMoney } from "../../shared/formatters";
import {
  commitTransactionImport,
  downloadImportTemplate,
  previewTransactionImport,
  type ImportPreviewResponse,
  type ImportPreviewRow,
} from "./api";

type Props = {
  open: boolean;
  onClose: () => void;
  onImported?: (count: number) => void;
};

const KIND_CHOICES = ["expense", "income", "savings", "repayment", "transfer", "lent", "borrowed"] as const;
const FREQ_CHOICES = ["one_time", "monthly", "daily", "annually"] as const;

export function BulkImportModal({ open, onClose, onImported }: Props) {
  const { csrfToken } = useSession();
  const { showAlert } = useCustomAlert();
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [downloadingFmt, setDownloadingFmt] = useState<"csv" | "xlsx" | null>(null);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [rows, setRows] = useState<ImportPreviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useModalScrollLock(open, onClose);

  function reset() {
    setPreview(null);
    setRows([]);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function handleClose() {
    reset();
    onClose();
  }

  async function handleDownloadTemplate(format: "csv" | "xlsx") {
    setDownloadingFmt(format);
    try {
      await downloadImportTemplate(format);
      showAlert(`Downloaded ${format.toUpperCase()} template.`, "success");
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Could not download template.", "error");
    } finally {
      setDownloadingFmt(null);
    }
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setParsing(true);
    try {
      const res = await previewTransactionImport(file, csrfToken);
      setPreview(res);
      setRows(res.rows || []);
      showAlert(`Read ${res.total_rows} row(s) from ${res.filename}. Please review before importing.`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not read file.";
      setError(msg);
      showAlert(msg, "error");
    } finally {
      setParsing(false);
    }
  }

  function updateRow(idx: number, patch: Partial<ImportPreviewRow>) {
    setRows((curr) =>
      curr.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        // Re-evaluate basic validity live when user edits inline
        const errs: string[] = [];
        if (!next.transaction_date || !/^\d{4}-\d{2}-\d{2}$/.test(next.transaction_date)) {
          errs.push("Invalid date");
        }
        const amtNum = Number(next.amount);
        if (!next.amount || Number.isNaN(amtNum) || amtNum <= 0) {
          errs.push("Amount > 0 required");
        }
        if (!next.description.trim()) errs.push("Description required");
        if (next.recurring_months !== null && (next.recurring_months < 1 || next.recurring_months > 600)) {
          errs.push("Months 1–600");
        }
        next.errors = errs;
        next.status = errs.length ? "error" : next.warnings.length ? "warning" : "valid";
        return next;
      }),
    );
  }

  const selectedRows = rows.filter((r) => r.include && r.errors.length === 0);
  const selectedTotal = selectedRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const errorCount = rows.filter((r) => r.errors.length > 0).length;
  const dupCount = rows.filter((r) => r.is_duplicate).length;

  async function handleCommit() {
    if (selectedRows.length === 0) {
      showAlert("Select at least one valid row to import.", "warning");
      return;
    }
    setCommitting(true);
    try {
      const res = await commitTransactionImport(
        selectedRows.map((r) => ({
          transaction_date: r.transaction_date,
          kind: r.kind,
          amount: r.amount,
          category: r.category || "other",
          description: r.description.trim(),
          frequency: r.frequency || "one_time",
          recurring_months: r.frequency === "monthly" ? r.recurring_months : null,
        })),
        csrfToken,
      );
      showAlert(
        `Imported ${res.created_count} transaction${res.created_count === 1 ? "" : "s"}${res.skipped_count ? ` (${res.skipped_count} skipped)` : ""}.`,
        "success",
      );
      window.dispatchEvent(new CustomEvent("app:sync-tick"));
      onImported?.(res.created_count);
      handleClose();
    } catch (err) {
      showAlert(err instanceof Error ? err.message : "Bulk import failed.", "error");
    } finally {
      setCommitting(false);
    }
  }

  if (!open) return null;

  return createPortal(
    <div
      className="ds-modal-backdrop ds-platform-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bi-title"
      onClick={handleClose}
    >
      <div className="ds-modal ds-platform-modal bi-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ds-platform-header">
          <div>
            <span className="ds-platform-eyebrow">📄 {t("bi.eyebrow", "BULK IMPORT")}</span>
            <h2 id="bi-title">{t("bi.title", "Import PDF, Excel, or CSV Statements")}</h2>
            <p>
              {t(
                "bi.subtitle",
                "Upload SBI / HDFC / ICICI / Axis EMI or bank PDFs, or use our validated Excel/CSV template. Review every row before anything is saved.",
              )}
            </p>
          </div>
          <button className="icon-close-button" type="button" aria-label={t("common.close", "Close")} onClick={handleClose}>
            ×
          </button>
        </div>

        <div className="ds-platform-body">
          {!preview && (
            <>
              <div className="bi-template-bar">
                <div>
                  <strong>{t("bi.step1", "1. Need a ready-to-fill template?")}</strong>
                  <span>{t("bi.step1Desc", "Excel (.xlsx) includes dropdown lists & column instructions.")}</span>
                </div>
                <div className="bi-template-btns">
                  <button
                    type="button"
                    className="secondary-button bi-action-btn"
                    disabled={downloadingFmt !== null}
                    onClick={() => void handleDownloadTemplate("xlsx")}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 3v12" />
                      <path d="m7 10 5 5 5-5" />
                      <path d="M5 21h14" />
                    </svg>
                    <span>{downloadingFmt === "xlsx" ? t("common.loading", "Loading…") : t("bi.excelBtn", "Excel (.xlsx)")}</span>
                  </button>
                  <button
                    type="button"
                    className="secondary-button bi-action-btn"
                    disabled={downloadingFmt !== null}
                    onClick={() => void handleDownloadTemplate("csv")}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 3v12" />
                      <path d="m7 10 5 5 5-5" />
                      <path d="M5 21h14" />
                    </svg>
                    <span>{downloadingFmt === "csv" ? t("common.loading", "Loading…") : t("bi.csvBtn", "CSV Template")}</span>
                  </button>
                </div>
              </div>

              <div
                className={`bi-dropzone${dragging ? " is-dragging" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") fileRef.current?.click();
                }}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xlsx,.xlsm,.pdf"
                  hidden
                  onChange={(e) => void handleFile(e.target.files?.[0])}
                />
                <div className="bi-drop-icon" aria-hidden="true">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <path d="m17 8-5-5-5 5" />
                    <path d="M12 3v12" />
                  </svg>
                </div>
                <strong>
                  {parsing ? t("bi.parsing", "Reading & validating your file…") : t("bi.step2", "2. Upload your PDF, Excel, or CSV file")}
                </strong>
                <button
                  type="button"
                  className="primary-button bi-choose-btn"
                  disabled={parsing}
                  onClick={(e) => {
                    e.stopPropagation();
                    fileRef.current?.click();
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <path d="m17 8-5-5-5 5" />
                    <path d="M12 3v12" />
                  </svg>
                  <span>{parsing ? t("bi.parsing", "Reading…") : t("bi.chooseFile", "Choose File")}</span>
                </button>
                <span>{t("bi.dropHint", "Supports SBI/HDFC/ICICI/Axis EMI PDFs, bank statements, .xlsx & .csv (max 6 MB)")}</span>
              </div>

              {error && <div className="inline-alert" role="alert">{error}</div>}
            </>
          )}

          {preview && (
            <>
              <div className="bi-summary-strip">
                <span className="bi-badge is-info">{preview.source_type.toUpperCase()} · {preview.filename}</span>
                <span className="bi-badge is-valid">{selectedRows.length} selected</span>
                {dupCount > 0 && <span className="bi-badge is-warn">{dupCount} duplicate{dupCount === 1 ? "" : "s"}</span>}
                {errorCount > 0 && <span className="bi-badge is-err">{errorCount} error{errorCount === 1 ? "" : "s"}</span>}
                <button type="button" className="ls-chip" onClick={reset}>
                  ↺ Upload different file
                </button>
              </div>
              <p className="bi-note">{preview.parser_note}</p>

              <div className="bi-table-wrap">
                <table className="bi-table">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select all valid rows"
                          checked={rows.length > 0 && rows.every((r) => r.errors.length > 0 || r.include)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setRows((curr) =>
                              curr.map((r) => ({ ...r, include: r.errors.length === 0 ? checked : false })),
                            );
                          }}
                        />
                      </th>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Amount</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th>Repeat</th>
                      <th>Months</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, idx) => (
                      <tr key={row.row_number} className={`bi-row is-${row.status}`}>
                        <td>
                          <input
                            type="checkbox"
                            checked={row.include}
                            disabled={row.errors.length > 0}
                            onChange={(e) => updateRow(idx, { include: e.target.checked })}
                          />
                        </td>
                        <td>
                          <input
                            type="date"
                            value={row.transaction_date}
                            onChange={(e) => updateRow(idx, { transaction_date: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            value={row.kind}
                            onChange={(e) => updateRow(idx, { kind: e.target.value as ImportPreviewRow["kind"] })}
                          >
                            {KIND_CHOICES.map((k) => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={row.amount}
                            style={{ width: 92 }}
                            onChange={(e) => updateRow(idx, { amount: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={row.category}
                            style={{ width: 100 }}
                            onChange={(e) => updateRow(idx, { category: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            value={row.description}
                            style={{ minWidth: 165 }}
                            onChange={(e) => updateRow(idx, { description: e.target.value })}
                          />
                        </td>
                        <td>
                          <select
                            value={row.frequency}
                            onChange={(e) =>
                              updateRow(idx, {
                                frequency: e.target.value as ImportPreviewRow["frequency"],
                                recurring_months: e.target.value === "monthly" ? row.recurring_months : null,
                              })
                            }
                          >
                            {FREQ_CHOICES.map((f) => (
                              <option key={f} value={f}>{f}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            min="1"
                            max="600"
                            placeholder="—"
                            disabled={row.frequency !== "monthly"}
                            value={row.recurring_months ?? ""}
                            style={{ width: 64 }}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              updateRow(idx, { recurring_months: raw ? parseInt(raw, 10) || null : null });
                            }}
                          />
                        </td>
                        <td>
                          {row.errors.length > 0 ? (
                            <span className="bi-status is-err" title={row.errors.join(" ")}>
                              Error
                            </span>
                          ) : row.is_duplicate ? (
                            <span className="bi-status is-warn" title={row.warnings.join(" ")}>
                              Duplicate
                            </span>
                          ) : (
                            <span className="bi-status is-valid">Ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="ds-platform-footer">
          <span className="ds-platform-foot-note">
            {preview
              ? `${selectedRows.length} row(s) selected · Total volume ${formatMoney(String(selectedTotal), rows[0]?.currency || "INR")}`
              : t("bi.footerSafe", "Zero records are saved until you review and click Import.")}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="secondary-button" onClick={handleClose}>
              {t("common.cancel", "Cancel")}
            </button>
            {preview && (
              <button
                type="button"
                className="primary-button"
                disabled={committing || selectedRows.length === 0}
                onClick={() => void handleCommit()}
              >
                {committing ? t("common.loading", "Importing…") : `${t("bi.importBtn", "Import")} ${selectedRows.length}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
