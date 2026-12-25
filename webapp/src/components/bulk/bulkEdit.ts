import type { ReactNode } from "react";

/**
 * The rules of a bulk-edit table, kept apart from the components so they run (and are tested) without a screen.
 * Nothing here names a business: a row is an id and some values, a column is a key and a kind, and a "percent of a
 * reference" is three functions the caller passes in.
 */

/** What a cell holds: a number, text, or nothing. */
export type BulkValue = number | string | null;

/** The editable values of one row, by column key. A missing key reads as nothing. */
export type BulkValues = Record<string, BulkValue>;

/** How a cell is typed. */
export type BulkKind = "number" | "money" | "percent" | "text";

/**
 * A percent off a reference value, for a column whose number is "so much below (or above) another number" (an
 * offered amount against a list amount, a reduced fee against a list fee). The table knows nothing about the
 * rule: the caller says what the reference is, and how a percent turns into a value and back, including any
 * rounding (down to a hundred, to a whole percent).
 */
export interface PercentRule<T = unknown> {
  /** The number this row's value is measured against; null or undefined when the row has none. */
  reference: (row: BulkRow<T>) => number | null | undefined;
  /** The value that sits `percent` off `reference`, rounded the way the caller wants it. */
  fromPercent: (reference: number, percent: number) => number;
  /** The percent a `value` sits off `reference`, rounded the way the caller wants it. */
  toPercent: (reference: number, value: number) => number;
}

export interface BulkColumn<T = unknown> {
  key: string;
  label: string;
  /** Absent: a read-only column, drawn by `render`. */
  kind?: BulkKind;
  /** Draws the cell's content where it is read-only, or in place of the field on a row that cannot edit. */
  render?: (row: BulkRow<T>) => ReactNode;
  /** The column's track on the grid: any CSS size ("2fr", "120px"). Equal shares when left out. */
  width?: string;
  align?: "start" | "end";
  placeholder?: string;
  /** Decimal places a `number` or `percent` field takes: 0 for a number, 2 for a percent, by default. */
  decimals?: number;
  /** The ISO currency code of a `money` field; the app's currency when left out. */
  currency?: string;
  allowNegative?: boolean;
  /** An editable column the row cannot edit right now. */
  readOnly?: (row: BulkRow<T>) => boolean;
  /**
   * Makes the column a percent-of-a-reference helper: its value is the percent that `rule` finds between each
   * row's reference and the value of this column. A `percent` column that names another column in `of` is a
   * view of that column, never a value of its own.
   */
  percent?: PercentRule<T>;
  /** A `percent` column's partner: the column whose value it shows as a percent (and sets, when typed in). */
  of?: string;
  /** How the stacked phone card draws the column: a labelled field, a plain line of detail, or not at all. */
  stacked?: "field" | "meta" | "hidden";
  /** Left out of the quick-fill row. */
  quickFill?: boolean;
}

export interface BulkRow<T = unknown> {
  id: string;
  /** What the lead cells draw from. The table never reads it. */
  data?: T;
  /** The row's name, for the words a screen reader hears ("Remove …", "Select …"). */
  label?: string;
  values: BulkValues;
  /** The values last saved. A cell that differs from it is a change; a row without it holds no changes. */
  saved?: BulkValues;
  /** The whole row is read-only (true), or only these columns are. */
  readOnly?: boolean | readonly string[];
}

export interface BulkGroup<T = unknown> {
  id: string;
  /** The group's own row above its children. Left out, the group is just its rows, with no header of its own. */
  header?: ReactNode;
  /** The group's name, for the words a screen reader hears. */
  label?: string;
  rows: BulkRow<T>[];
}

/** One cell changed: the unit a table, a quick fill and a screen's own code all speak. */
export interface BulkChange {
  rowId: string;
  column: string;
  value: BulkValue;
}

/** Where a cell's error is looked up in `errors`: "<row id>.<column key>". */
export const bulkCellKey = (rowId: string, column: string): string => `${rowId}.${column}`;

/** Every row of every group, in order. */
export const flattenRows = <T>(groups: readonly BulkGroup<T>[]): BulkRow<T>[] =>
  groups.flatMap((g) => g.rows);

/** A cell the person may type into: the column edits, the row allows it, and the column's own check agrees. */
export function isEditable<T>(column: BulkColumn<T>, row: BulkRow<T>): boolean {
  if (!column.kind) return false;
  if (row.readOnly === true) return false;
  if (Array.isArray(row.readOnly) && row.readOnly.includes(column.key)) return false;
  return !column.readOnly?.(row);
}

/** The column a view column shows, or undefined for a column that holds a value of its own. */
export function targetOf<T>(
  column: BulkColumn<T>,
  columns: readonly BulkColumn<T>[],
): BulkColumn<T> | undefined {
  return column.of ? columns.find((c) => c.key === column.of) : undefined;
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The percent a view column shows for a row, or null when the row has no reference or no value yet. */
export function percentShown<T>(
  column: BulkColumn<T>,
  columns: readonly BulkColumn<T>[],
  row: BulkRow<T>,
): number | null {
  const target = targetOf(column, columns);
  const rule = target?.percent;
  if (!target || !rule) return null;
  const reference = rule.reference(row);
  const value = row.values[target.key];
  if (!isNumber(reference) || !isNumber(value)) return null;
  return rule.toPercent(reference, value);
}

/** What a cell shows: its own value, or for a view column the percent its partner's value works out to. */
export function shownValue<T>(
  column: BulkColumn<T>,
  columns: readonly BulkColumn<T>[],
  row: BulkRow<T>,
): BulkValue {
  if (column.of) return percentShown(column, columns, row);
  return row.values[column.key] ?? null;
}

/**
 * What typing `value` into a cell changes. A plain column changes itself; a view column changes the column it
 * shows, through the rule's `fromPercent` (nothing, when the row has no reference to measure against).
 */
export function changesFor<T>(
  column: BulkColumn<T>,
  columns: readonly BulkColumn<T>[],
  row: BulkRow<T>,
  value: BulkValue,
): BulkChange[] {
  if (!column.of) return [{ rowId: row.id, column: column.key, value }];
  const target = targetOf(column, columns);
  const rule = target?.percent;
  if (!target || !rule) return [];
  if (value === null || value === "") return [{ rowId: row.id, column: target.key, value: null }];
  const reference = rule.reference(row);
  const percent = Number(value);
  if (!isNumber(reference) || !Number.isFinite(percent)) return [];
  return [{ rowId: row.id, column: target.key, value: rule.fromPercent(reference, percent) }];
}

/** The groups with the changes laid in. Rows and groups nothing touched are the same objects as before. */
export function applyChanges<T>(
  groups: readonly BulkGroup<T>[],
  changes: readonly BulkChange[],
): BulkGroup<T>[] {
  if (changes.length === 0) return [...groups];
  const byRow = new Map<string, BulkChange[]>();
  for (const c of changes) byRow.set(c.rowId, [...(byRow.get(c.rowId) ?? []), c]);
  return groups.map((group) => {
    if (!group.rows.some((r) => byRow.has(r.id))) return group;
    return {
      ...group,
      rows: group.rows.map((row) => {
        const mine = byRow.get(row.id);
        if (!mine) return row;
        const values = { ...row.values };
        for (const c of mine) values[c.column] = c.value;
        return { ...row, values };
      }),
    };
  });
}

const same = (a: BulkValue | undefined, b: BulkValue | undefined): boolean =>
  (a ?? null) === (b ?? null);

/** The editable columns that hold a value of their own (a view column is not stored, so it is never a change). */
const stored = <T>(columns: readonly BulkColumn<T>[]) => columns.filter((c) => c.kind && !c.of);

/** Which columns of a row differ from what was last saved. */
export function changedColumns<T>(row: BulkRow<T>, columns: readonly BulkColumn<T>[]): string[] {
  const saved = row.saved;
  if (!saved) return [];
  return stored(columns)
    .filter((c) => !same(row.values[c.key], saved[c.key]))
    .map((c) => c.key);
}

/** How many cells differ from what was last saved. */
export function countChangedCells<T>(
  groups: readonly BulkGroup<T>[],
  columns: readonly BulkColumn<T>[],
): number {
  return flattenRows(groups).reduce((n, row) => n + changedColumns(row, columns).length, 0);
}

/** How many rows have at least one cell that differs from what was last saved. */
export function countChangedRows<T>(
  groups: readonly BulkGroup<T>[],
  columns: readonly BulkColumn<T>[],
): number {
  return flattenRows(groups).filter((row) => changedColumns(row, columns).length > 0).length;
}

/** What a quick fill asks for: a value for a column, typed in the quick-fill row. */
export type QuickFillValues = Record<string, BulkValue>;

/** What a quick fill did. `skipped` counts the rows a percent could not be worked out for (no reference). */
export interface QuickFillResult {
  changes: BulkChange[];
  /** Rows that took at least one value. */
  rows: number;
  skipped: number;
}

/**
 * The changes that putting `values` into `targets` makes, in column order (so a later column wins over an earlier
 * one that writes the same cell). A cell the row cannot edit is left alone; a percent is turned into a value by
 * the column's rule and, for a row with no reference, skipped and counted.
 */
export function planQuickFill<T>(
  columns: readonly BulkColumn<T>[],
  targets: readonly BulkRow<T>[],
  values: QuickFillValues,
): QuickFillResult {
  const changes: BulkChange[] = [];
  const touched = new Set<string>();
  const skipped = new Set<string>();
  for (const column of columns) {
    const value = values[column.key];
    if (value === undefined || value === null || value === "") continue;
    for (const row of targets) {
      const target = targetOf(column, columns) ?? column;
      if (!isEditable(target, row) || !isEditable(column, row)) continue;
      const made = changesFor(column, columns, row, value);
      if (made.length === 0) {
        skipped.add(row.id);
        continue;
      }
      changes.push(...made);
      touched.add(row.id);
    }
  }
  return {
    changes,
    rows: touched.size,
    skipped: [...skipped].filter((id) => !touched.has(id)).length,
  };
}
