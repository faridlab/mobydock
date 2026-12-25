/**
 * Minimal CSV export: RFC-4180 quoting, text never read as a formula (it gets a leading apostrophe, which the import
 * takes off again), triggers a browser download.
 */

// A spreadsheet runs a cell as a formula when it starts with one of these. Leading apostrophes count too, so that
// reading a file back can take exactly the one that was added.
const FORMULA_LIKE = /^'*[=+\-@\t\r]/;
// Digits with a sign, separators or an exponent run nothing: a negative amount stays a number.
const PLAIN_NUMBER = /^[+-]?\d+([.,]\d+)*([eE][+-]?\d+)?$/;

const needsGuard = (s: string) => FORMULA_LIKE.test(s) && !PLAIN_NUMBER.test(s);

/** Takes off the apostrophe `toCsv` put before text that starts like a formula. */
export function unguardCell(s: string): string {
  return s.startsWith("'") && needsGuard(s.slice(1)) ? s.slice(1) : s;
}

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (value instanceof Date) s = value.toISOString();
  else if (typeof value === "object") s = JSON.stringify(value);
  else s = String(value);
  if (typeof value === "string" && needsGuard(s)) s = `'${s}`;
  // Quote what would end a cell or a row, in a spreadsheet set to semicolons or tabs too; double internal quotes.
  return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Build a CSV string from headers + rows. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCell).join(",")];
  for (const row of rows) lines.push(row.map(escapeCell).join(","));
  return lines.join("\r\n");
}

/** Build and download a CSV file. */
export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const blob = new Blob(["﻿", toCsv(headers, rows)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
