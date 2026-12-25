import { toCsv, unguardCell } from "./csv";

/**
 * Spreadsheet files in and out of the browser, as the list's Export and Import dialogs use them: an Excel workbook
 * (.xlsx, one sheet) or a CSV. The .xlsx libraries are loaded only when a file is written or read, so no other page
 * carries them.
 */

export type SheetFormat = "xlsx" | "csv";

/** The largest file Import reads. */
export const SHEET_MAX_BYTES = 5 * 1024 * 1024;

type Cell = string | number | boolean | Date | null;

/** A cell as a spreadsheet holds it: a number stays a number, a date a date, anything else its text. */
export function cellOf(value: unknown): Cell {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || typeof value === "boolean" || value instanceof Date)
    return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function save(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Write `headers` and `rows` as a file named `name` (the format's ending is added) and hand it to the browser. */
export async function writeSheet(
  name: string,
  format: SheetFormat,
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): Promise<void> {
  const cells = rows.map((r) => r.map(cellOf));
  if (format === "csv") {
    const text = toCsv([...headers], cells);
    save(new Blob(["﻿", text], { type: "text/csv;charset=utf-8;" }), `${name}.csv`);
    return;
  }
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const data = [
    headers.map((h) => ({ value: h, fontWeight: "bold" as const })),
    ...cells.map((r) => r.map((value) => ({ value }))),
  ];
  // biome-ignore lint/suspicious/noExplicitAny: the library's cell type is a union this shape satisfies
  const blob = await writeXlsxFile(data as any).toBlob();
  save(blob, `${name}.xlsx`);
}

/** Parse CSV text (RFC 4180: quoted cells, doubled quotes, commas or semicolons, CRLF or LF) into rows of cells. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  // Separators inside a quoted title say nothing about the file's own.
  const firstLine = body.replace(/"[^"]*"/g, "").split(/\r?\n/, 1)[0] ?? "";
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** What a file holds: its column titles (its first row) and each row after it as titles to values. */
export interface SheetRead {
  headers: string[];
  rows: Record<string, unknown>[];
}

/** Read the first sheet of an .xlsx, or a CSV, as titled rows. Blank rows are dropped. */
export async function readSheet(file: File): Promise<SheetRead> {
  let table: unknown[][];
  if (/\.csv$/i.test(file.name)) {
    table = parseCsv(await file.text()).map((r) => r.map(unguardCell));
  } else {
    const { readSheet: read } = await import("read-excel-file/browser");
    table = (await read(file)) as unknown[][];
  }
  const [head = [], ...body] = table;
  const headers = head.map((h) => String(h ?? "").trim());
  const rows = body
    .filter((r) => r.some((c) => c !== null && c !== undefined && String(c).trim() !== ""))
    .map((r) =>
      Object.fromEntries(
        headers.map((h, i) => {
          const v = r[i];
          return [h, v instanceof Date ? v.toISOString().slice(0, 10) : (v ?? null)];
        }),
      ),
    );
  return { headers: headers.filter(Boolean), rows };
}
