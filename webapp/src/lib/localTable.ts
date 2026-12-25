import type { OnChangeFn, PaginationState, SortingState, Updater } from "@tanstack/react-table";
import { useEffect, useMemo, useState } from "react";

/**
 * A list that arrives whole (a report the service answers in one go) shown through `DataTable`, which pages and sorts
 * on the server: this hook does both in the browser, over every row, and hands the table the props it expects.
 *
 *   const table = useLocalTable(report.rows, { pageSize: 25, sort: [{ id: "revenue", desc: true }] });
 *   <DataTable columns={columns} {...table} />
 *
 * - **Sorting** reads each column's value with `sortValue` (the row's field of the column's id, by default): numbers
 *   by size, dates and texts in the interface's alphabetical order, a missing value always last.
 * - **Paging** cuts the sorted rows into pages of `pageSize`; a new list (another period) starts again on page one,
 *   and a page past the end comes back to the last.
 */
export interface LocalTableOptions<T> {
  pageSize?: number;
  /** The order the list opens in; absent, the order the rows came in. */
  sort?: SortingState;
  /** A column's value to sort by, when it is not the row's field of the column's id (a total worked out per row). */
  sortValue?: (row: T, columnId: string) => unknown;
}

export interface LocalTable<T> {
  data: T[];
  totalRows: number;
  pagination: PaginationState;
  onPaginationChange: OnChangeFn<PaginationState>;
  sorting: SortingState;
  onSortingChange: OnChangeFn<SortingState>;
}

const isMissing = (v: unknown) => v === null || v === undefined || v === "";

/** How two values of a column compare: numbers by size, anything else as text; a missing value is always last. */
export function compareValues(a: unknown, b: unknown, desc = false): number {
  if (isMissing(a) && isMissing(b)) return 0;
  if (isMissing(a)) return 1;
  if (isMissing(b)) return -1;
  const na =
    typeof a === "number" ? a : typeof a === "string" && a.trim() !== "" ? Number(a) : Number.NaN;
  const nb =
    typeof b === "number" ? b : typeof b === "string" && b.trim() !== "" ? Number(b) : Number.NaN;
  const order =
    Number.isFinite(na) && Number.isFinite(nb)
      ? na - nb
      : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
  return desc ? -order : order;
}

/** The rows in the order `sorting` asks for, ties kept in the order they came (a stable sort). */
export function sortRows<T>(
  rows: readonly T[],
  sorting: SortingState,
  sortValue: (row: T, columnId: string) => unknown = (row, id) =>
    (row as Record<string, unknown>)[id],
): T[] {
  if (sorting.length === 0) return [...rows];
  return rows
    .map((row, index) => ({ row, index }))
    .sort((x, y) => {
      for (const s of sorting) {
        const c = compareValues(sortValue(x.row, s.id), sortValue(y.row, s.id), s.desc);
        if (c !== 0) return c;
      }
      return x.index - y.index;
    })
    .map((x) => x.row);
}

const apply = <S>(u: Updater<S>, was: S): S =>
  typeof u === "function" ? (u as (s: S) => S)(was) : u;

export function useLocalTable<T>(
  rows: readonly T[] | undefined,
  { pageSize = 25, sort = [], sortValue }: LocalTableOptions<T> = {},
): LocalTable<T> {
  const [sorting, setSorting] = useState<SortingState>(sort);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });
  const all = rows ?? [];

  // Another list (a new period, a new filter) starts on its first page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reacts to a new list only
  useEffect(() => {
    setPagination((p) => (p.pageIndex === 0 ? p : { ...p, pageIndex: 0 }));
  }, [rows]);

  const sorted = useMemo(() => sortRows(all, sorting, sortValue), [all, sorting, sortValue]);
  const lastPage = Math.max(0, Math.ceil(sorted.length / pagination.pageSize) - 1);
  const pageIndex = Math.min(pagination.pageIndex, lastPage);
  const start = pageIndex * pagination.pageSize;

  return {
    data: sorted.slice(start, start + pagination.pageSize),
    totalRows: sorted.length,
    pagination: { pageIndex, pageSize: pagination.pageSize },
    onPaginationChange: (u) => setPagination((was) => apply(u, was)),
    sorting,
    onSortingChange: (u) => {
      setSorting((was) => apply(u, was));
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    },
  };
}
