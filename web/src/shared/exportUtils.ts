export type ExportColumn<T> = {
  header: string;
  value: (row: T) => string | number | null | undefined;
};

function escapeCsvCell(raw: string | number | null | undefined): string {
  const text = String(raw ?? "");
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function downloadCsv<T>(
  filename: string,
  columns: ExportColumn<T>[],
  rows: T[],
): void {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(",");
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(c.value(row))).join(","),
  );
  // Prepend UTF-8 BOM so Excel renders ₹ and accented characters cleanly
  const csvContent = `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Normalizes text for standard PDF Type1 Helvetica (WinAnsi) encoding
 * so currency symbols and punctuation never render as garbled glyphs.
 */
function sanitizePdfText(raw: string | number | null | undefined): string {
  return String(raw ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/€/g, "EUR ")
    .replace(/£/g, "GBP ")
    .replace(/[—–−]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/•/g, "-")
    .replace(/…/g, "...")
    .replace(/\r?\n/g, " ")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pdfEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function truncateToChars(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 3) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 3)}...`;
}

function buildPdfBytes(
  title: string,
  headers: string[],
  dataRows: string[][],
  subtitle?: string,
): Uint8Array {
  // Landscape A4 (842 x 595 pt) gives spacious columns for financial statements
  const pageWidth = 842;
  const pageHeight = 595;
  const marginX = 36;
  const usableWidth = pageWidth - marginX * 2;
  const colCount = Math.max(1, headers.length);
  const colWidth = usableWidth / colCount;
  const maxCharsPerCell = Math.max(10, Math.floor((colWidth - 8) / 4.9));

  const rowHeight = 20;
  const headerRowHeight = 22;
  const firstPageTableTop = pageHeight - 108;
  const nextPageTableTop = pageHeight - 62;
  const bottomLimit = 44;

  const pagesContent: string[] = [];
  let rowIndex = 0;
  let pageNum = 0;
  const timestamp = sanitizePdfText(new Date().toLocaleString());

  do {
    pageNum += 1;
    const cmds: string[] = [];
    const tableTop = pageNum === 1 ? firstPageTableTop : nextPageTableTop;

    // Top brand header
    if (pageNum === 1) {
      cmds.push("0.059 0.125 0.239 rg"); // #0f203d
      cmds.push(`0 ${pageHeight - 64} ${pageWidth} 64 re f`);
      cmds.push("1 1 1 rg");
      cmds.push("BT /F2 9 Tf 36 567 Td (FINUBRIA  |  FINANCIAL STATEMENT) Tj ET");
      cmds.push("BT /F2 17 Tf 36 544 Td (" + pdfEscape(truncateToChars(sanitizePdfText(title), 70)) + ") Tj ET");
      cmds.push("0.82 0.87 0.94 rg");
      cmds.push(
        `BT /F1 8.5 Tf ${pageWidth - 220} 562 Td (Generated: ${pdfEscape(truncateToChars(timestamp, 32))}) Tj ET`,
      );
      cmds.push(
        `BT /F1 8.5 Tf ${pageWidth - 220} 549 Td (${dataRows.length} record(s)) Tj ET`,
      );
      if (subtitle) {
        cmds.push("0.32 0.39 0.49 rg");
        cmds.push(
          `BT /F1 9.5 Tf 36 ${pageHeight - 86} Td (${pdfEscape(truncateToChars(sanitizePdfText(subtitle), 120))}) Tj ET`,
        );
      }
    } else {
      cmds.push("0.059 0.125 0.239 rg");
      cmds.push(`BT /F2 10 Tf 36 ${pageHeight - 36} Td (${pdfEscape(truncateToChars(sanitizePdfText(title), 80))} - Page ${pageNum}) Tj ET`);
      cmds.push("0.88 0.91 0.95 RG 0.8 w");
      cmds.push(`36 ${pageHeight - 44} m ${pageWidth - 36} ${pageHeight - 44} l S`);
    }

    // Table header bar
    let y = tableTop;
    cmds.push("0.059 0.125 0.239 rg");
    cmds.push(`${marginX} ${y - headerRowHeight} ${usableWidth} ${headerRowHeight} re f`);
    cmds.push("1 1 1 rg");
    for (let c = 0; c < colCount; c += 1) {
      const x = marginX + c * colWidth + 6;
      cmds.push(
        `BT /F2 8.5 Tf ${x.toFixed(1)} ${(y - 14.5).toFixed(1)} Td (${pdfEscape(truncateToChars(sanitizePdfText(headers[c]), maxCharsPerCell))}) Tj ET`,
      );
    }
    y -= headerRowHeight;

    if (dataRows.length === 0 && pageNum === 1) {
      cmds.push("0.97 0.98 0.99 rg");
      cmds.push(`${marginX} ${y - 28} ${usableWidth} 28 re f`);
      cmds.push("0.39 0.46 0.55 rg");
      cmds.push(`BT /F1 9 Tf ${marginX + 10} ${(y - 17).toFixed(1)} Td (No records to export.) Tj ET`);
    } else {
      let localIdx = 0;
      while (rowIndex < dataRows.length && y - rowHeight >= bottomLimit) {
        if (localIdx % 2 === 1) {
          cmds.push("0.969 0.98 0.992 rg");
          cmds.push(`${marginX} ${y - rowHeight} ${usableWidth} ${rowHeight} re f`);
        }
        cmds.push("0.89 0.91 0.95 RG 0.5 w");
        cmds.push(`${marginX} ${y - rowHeight} m ${marginX + usableWidth} ${y - rowHeight} l S`);
        cmds.push("0.118 0.161 0.231 rg");
        const row = dataRows[rowIndex];
        for (let c = 0; c < colCount; c += 1) {
          const x = marginX + c * colWidth + 6;
          cmds.push(
            `BT /F1 8 Tf ${x.toFixed(1)} ${(y - 13.5).toFixed(1)} Td (${pdfEscape(truncateToChars(sanitizePdfText(row[c]), maxCharsPerCell))}) Tj ET`,
          );
        }
        y -= rowHeight;
        rowIndex += 1;
        localIdx += 1;
      }
    }

    // Footer
    cmds.push("0.42 0.49 0.58 rg");
    cmds.push(`BT /F1 8 Tf ${marginX} 24 Td (Finubria - Your money. Your trust. Your control.  |  Yukti Genesis) Tj ET`);
    cmds.push(`BT /F1 8 Tf ${pageWidth - 108} 24 Td (Page ${pageNum}) Tj ET`);
    pagesContent.push(cmds.join("\n"));
  } while (rowIndex < dataRows.length);

  // Assemble valid PDF 1.4 object graph
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length; // 1-indexed object number
  };

  const catalogId = addObj(""); // placeholder 1
  const pagesId = addObj(""); // placeholder 2
  const fontRegularId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBoldId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  const pageIds: number[] = [];
  for (const stream of pagesContent) {
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  const encoder = new TextEncoder();
  const chunks: string[] = ["%PDF-1.4\n"];
  const offsets: number[] = [0];
  let bytePos = encoder.encode(chunks[0]).length;

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(bytePos);
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(entry);
    bytePos += encoder.encode(entry).length;
  }

  const xrefStart = bytePos;
  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    chunks.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  return encoder.encode(chunks.join(""));
}

/**
 * Generates a real binary .pdf report client-side and triggers an immediate file download
 * (just like CSV — never opens a new tab or browser print dialog).
 */
export function downloadPdf<T>(
  title: string,
  columns: ExportColumn<T>[],
  rows: T[],
  subtitle?: string,
  filename?: string,
): void {
  const headers = columns.map((c) => c.header);
  const dataRows = rows.map((row) => columns.map((c) => String(c.value(row) ?? "")));
  const pdfBytes = buildPdfBytes(title, headers, dataRows, subtitle);
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const safeBase = (filename || title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "finubria-report";
  const link = document.createElement("a");
  link.href = url;
  link.download = safeBase.endsWith(".pdf") ? safeBase : `${safeBase}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
