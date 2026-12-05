/**
 * Excel (.xlsx) and CSV files -> documents of up to 40 rows each.
 *
 * The first non-empty row is read as column names, and every row becomes a line like
 * "Row 5: Hotel: Maison Lumière; City: Paris; Rate: 1450". Keeping whole rows together
 * means a chunk never splits a row in half.
 *
 * Embeddings find rows by meaning; they cannot add up or count numbers reliably.
 */
import { parse as parseCsv } from "csv-parse/sync";
import ExcelJS from "exceljs";
import { toIsoDate } from "../dates";
import { slugify } from "../text";
import type { SourceDocument } from "../types";

const ROWS_PER_DOCUMENT = 40;

/** Source-key prefix owned by one file; re-uploading the file replaces it. */
export function spreadsheetPrefix(fileName: string): string {
  return `spreadsheet/${slugify(fileName)}/`;
}

/** Reads .xlsx or .csv. `date` is the file's date (YYYY-MM-DD), used for "may be outdated". */
export async function parseSpreadsheet(fileName: string, data: Uint8Array, date: string): Promise<SourceDocument[]> {
  const extension = fileName.toLowerCase().split(".").pop();
  if (extension === "csv") {
    const rows: string[][] = parseCsv(Buffer.from(data).toString("utf8"), { relax_column_count: true, bom: true });
    return tableToDocuments(fileName, "CSV", rows, date);
  }
  if (extension === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer);
    return workbook.worksheets.flatMap((sheet) => tableToDocuments(fileName, sheet.name, sheetRows(sheet), date));
  }
  throw new Error("Unsupported file type. Upload .xlsx or .csv (in Excel: File → Save As → .xlsx).");
}

/** Turns rows (index 0 = spreadsheet row 1) into documents. Pure, so it is unit tested. */
export function tableToDocuments(
  fileName: string,
  sheetName: string,
  rows: (string[] | undefined)[],
  date: string,
): SourceDocument[] {
  const numbered = rows
    .map((cells, index) => ({ rowNumber: index + 1, cells: (cells ?? []).map((cell) => String(cell ?? "").trim()) }))
    .filter((row) => row.cells.some(Boolean));
  const [header, ...dataRows] = numbered;
  if (!header || dataRows.length === 0) return [];

  const columns = header.cells.map((name, i) => name || `Column ${i + 1}`);
  const lines = dataRows.map(({ rowNumber, cells }) => ({
    rowNumber,
    text: `Row ${rowNumber}: ${cells
      .map((value, i) => (value ? `${columns[i] ?? `Column ${i + 1}`}: ${value}` : ""))
      .filter(Boolean)
      .join("; ")}`,
  }));

  const documents: SourceDocument[] = [];
  for (let start = 0; start < lines.length; start += ROWS_PER_DOCUMENT) {
    const block = lines.slice(start, start + ROWS_PER_DOCUMENT);
    const first = block[0]!.rowNumber;
    const last = block.at(-1)!.rowNumber;
    documents.push({
      sourceKey: `${spreadsheetPrefix(fileName)}${slugify(sheetName)}/rows-${first}-${last}`,
      title: `${fileName} — ${sheetName} (rows ${first}–${last})`,
      sourceType: "spreadsheet",
      author: null,
      date,
      text: [`Spreadsheet "${fileName}", sheet "${sheetName}".`, ...block.map((line) => line.text)].join("\n"),
    });
  }
  return documents;
}

function sheetRows(sheet: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      cells[column - 1] = cellText(cell.value);
    });
    rows[rowNumber - 1] = Array.from(cells, (cell) => cell ?? "");
  });
  return rows;
}

/** Excel cells can hold dates, rich text, hyperlinks and formulas; turn each into plain text. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return toIsoDate(value);
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("text" in value) return String(value.text);
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    return "";
  }
  return String(value);
}
