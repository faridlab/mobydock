import type { ColumnPriority } from "./types";

/**
 * Which list columns give way when a list is short of room.
 *
 * A list sits in whatever column the page gives it: the full width of a laptop, half of it beside an open
 * record panel. Rather than scrolling sideways (where the last columns slide under the pinned action
 * column and the reader cannot see them), the table keeps the columns that matter most and hides the
 * rest, lowest priority first, until what is left fits. Pure: the widths are estimates the table checks
 * against what it measures (`DataTable`).
 */

/** No data column is drawn narrower than this, so a two-line header stays readable. */
export const MIN_COLUMN_WIDTH = 96;

/** One column as the fit sees it. */
export interface FitColumn {
  id: string;
  /** The width it needs, in pixels. */
  width: number;
  /** 1 stays longest, 3 goes first. */
  priority: ColumnPriority;
  /** Never hidden for room: the title, the tick box, the pinned action columns, one a person asked for. */
  keep?: boolean;
}

/**
 * The columns to hide so the rest fit `width`: lowest priority first and, among equals, the rightmost
 * first. Kept columns never go, so a list too narrow even for those keeps them and scrolls. `extra` hides
 * that many more than the estimates call for, for a table that measured itself still too wide. A width of
 * 0 (not measured yet) hides nothing.
 */
export function fitColumns(columns: readonly FitColumn[], width: number, extra = 0): string[] {
  if (width <= 0) return [];
  let total = columns.reduce((sum, c) => sum + c.width, 0);
  const candidates = columns
    .map((c, order) => ({ ...c, order }))
    .filter((c) => !c.keep)
    .sort((a, b) => b.priority - a.priority || b.order - a.order);
  const hidden: string[] = [];
  let owed = extra;
  for (const c of candidates) {
    if (total <= width && owed <= 0) break;
    if (total <= width) owed -= 1;
    hidden.push(c.id);
    total -= c.width;
  }
  return hidden;
}

/** What a column holds, as far as its width and priority go. */
export interface ColumnTraits {
  /** The field kind (`string`, `text`, `number`, `date`, `enum`, `boolean`, `relation`, …). */
  kind?: string;
  /** The field behind it, for the money and key rules. */
  field?: string;
  /** Formatted as money (a `currency` format, or a money-like number field). */
  money?: boolean;
  /** A reference shown by the related record's name. */
  reference?: boolean;
  /** The record's status pill. */
  status?: boolean;
  /** Digits set flush right with no field behind them (a nested column). */
  numeric?: boolean;
  /** The column's header, in the current language. */
  header?: string;
}

/**
 * The priority a column has when the resource gives it none: the status and money stay longest; a
 * reference, a number, a choice or a flag next; a date, a long text and a raw key go first.
 */
export function defaultColumnPriority(c: ColumnTraits): ColumnPriority {
  if (c.status || c.money) return 1;
  if (c.field && /(^|_)id$/.test(c.field) && !c.reference) return 3;
  if (c.reference) return 2;
  switch (c.kind) {
    case "number":
    case "enum":
    case "boolean":
      return 2;
    case "date":
    case "datetime":
    case "text":
    case "json":
      return 3;
    case "string":
      return 2;
    default:
      return c.numeric ? 2 : 3;
  }
}

/** Roughly how wide a line of 12px interface text is. Generous on purpose: an under-estimate scrolls. */
export const textWidth = (text: string, px = 12): number => Math.ceil(text.length * px * 0.56);

/** Room a header cell spends around its words: padding and the sort arrow. */
const HEADER_CHROME = 40;

/**
 * The width a column needs: what its kind of value takes, and enough for its header on two lines at most,
 * never under `MIN_COLUMN_WIDTH`.
 */
export function estimateColumnWidth(c: ColumnTraits): number {
  const value = c.status
    ? 112
    : c.money
      ? 128
      : c.reference
        ? 150
        : c.kind === "date" || c.kind === "datetime"
          ? 116
          : c.kind === "text"
            ? 180
            : c.kind === "string"
              ? 140
              : c.kind === "enum"
                ? 116
                : 96;
  const header = c.header ? Math.ceil(textWidth(c.header) / 2) + HEADER_CHROME : 0;
  return Math.max(MIN_COLUMN_WIDTH, value, header);
}

/** The width of a button that holds `label` (the next-move column): its words, padding and border. */
export const actionButtonWidth = (label: string): number => Math.ceil(label.length * 13 * 0.5) + 56;

/**
 * A resource's priority for a column id, read by the id and, for a nested column, by its bare id too
 * (`nested:price` or `price`).
 */
export function priorityOf(
  table: Readonly<Record<string, ColumnPriority>> | undefined,
  id: string,
): ColumnPriority | undefined {
  if (!table) return undefined;
  return table[id] ?? (id.startsWith("nested:") ? table[id.slice("nested:".length)] : undefined);
}
