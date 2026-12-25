import type { ReactNode } from "react";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatRelative,
} from "@/lib/format";
import { markdownText } from "@/lib/markdown";
import { toPercent } from "@/lib/percent";
import type { CellFormat } from "./types";

/**
 * Display-format registry for LIST cells — the read-only mirror of `inputTokens`
 * (which formats the form/detail side). An entity declares `formats` in its
 * `src/resources/<name>/index.ts` config: a pure-data `Record<field, token | fn>`
 * where the value is either a string TOKEN (resolved here) or a
 * `(value, row) => ReactNode` function (the config folder is user-owned, so a
 * function may return JSX; a heavy custom cell still belongs in a Tier-2
 * `columns[].cell`).
 *
 * An explicit format ALWAYS wins over the name/kind heuristic in `defaultCell`.
 * The numeric/date tokens reuse the formatters in `@/lib/format` — one source of
 * truth for currency/number/date rendering across the panel (locale-driven via
 * `src/lib/config.ts`).
 */

/** Coerce a cell value to a finite number, or null for null/""/non-numeric — so a
 *  numeric token renders "-" instead of "NaN" for a bad value. */
function toNumberOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

const FORMAT_TOKENS: Record<string, (value: unknown) => ReactNode> = {
  /** 15000 → "$15,000" (locale/currency-driven) */
  currency: (v) => formatCurrency(toNumberOrNull(v)),
  /** 1500.5 → "1,500.5" (locale-driven) */
  number: (v) => formatNumber(toNumberOrNull(v)),
  /** ratio 0.15 → "15%" (stored as a 0..1 fraction). */
  percent: (v) => {
    const n = toPercent(v, "fraction");
    return n == null ? "-" : `${formatNumber(n)}%`;
  },
  /** basis points 1250 → "12,5%" (a `*_bps` rate, stored as a whole number of hundredths of a percent). */
  bps: (v) => {
    const n = toPercent(v, "bps");
    return n == null ? "-" : `${formatNumber(n)}%`;
  },
  /** a plain percent 12.5 → "12,5%" (stored as 0..100). */
  pct: (v) => {
    const n = toPercent(v, "percent");
    return n == null ? "-" : `${formatNumber(n)}%`;
  },
  /** ISO → "02 Jun 2026" */
  date: (v) => (v == null || v === "" ? "-" : formatDate(v as string)),
  /** ISO → "02 Jun 2026, 14:30" */
  datetime: (v) => (v == null || v === "" ? "-" : formatDateTime(v as string)),
  /** Markdown → its plain words on one line ("## Pertanyaan **umum**" → "Pertanyaan umum"); a cell has no room for formatting. */
  markdown: (v) => (v == null || v === "" ? "-" : markdownText(String(v)) || "-"),
  /** ISO → "2 hours ago" */
  relative: (v) => (v == null || v === "" ? "-" : formatRelative(v as string)),
};

/** Every valid display-format token — used by the formats guard test. */
export const FORMAT_TOKEN_NAMES = Object.keys(FORMAT_TOKENS);

/** Apply a {@link CellFormat} to a cell value. A function receives `(value, row)`;
 *  a string is looked up in the token registry (unknown token → raw string). The
 *  lookup is own-property-only so a token named like an Object.prototype member
 *  ("toString", "valueOf", …) can't resolve to an inherited function. */
export function applyFormat<T>(spec: CellFormat<T>, value: unknown, row: T): ReactNode {
  if (typeof spec === "function") return spec(value, row);
  const fn = Object.hasOwn(FORMAT_TOKENS, spec) ? FORMAT_TOKENS[spec] : undefined;
  return fn ? fn(value) : String(value ?? "");
}
