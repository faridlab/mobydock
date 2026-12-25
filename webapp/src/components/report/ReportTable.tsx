import type { ColumnDef, PaginationState, SortingState, Updater } from "@tanstack/react-table";
import { lazy, Suspense, useRef } from "react";
import { useT } from "@/lib/i18n";
import { useLocalTable } from "@/lib/localTable";
import { RowSkeleton } from "../page/Skeletons";
import s from "./report.module.css";
import { useScrollEdges } from "./useScrollEdges";

// The table engine is fetched with the first report that draws a table, not with the first load.
const DataTable = lazy(() =>
  import("@/components/DataTable").then((m) => ({ default: m.DataTable })),
) as unknown as typeof import("@/components/DataTable").DataTable;

/**
 * One page of a report the service pages itself: `rows` hold only that page, `total` is how many rows the report
 * has, and `onPage` is called when the person moves to another page or changes the page size. The order is the
 * service's own, so the table offers no sorting.
 */
export interface ReportPaging {
  total: number;
  /** The page shown, from 0. */
  page: number;
  pageSize: number;
  onPage: (page: number, pageSize: number) => void;
  /** The next page is loading; the rows on screen are the last one's. */
  loading?: boolean;
}

/**
 * A report's table: rows the service answered in one go, sorted and paged in the browser over every row, with the
 * list engine's own table look (a phone gets cards). Give `paging` for a report the service pages: the rows are
 * then the one page it answered, and the pager asks for the others. Put it inside a `ReportCard` so the card owns the loading and
 * failed states; `rows` is then always there.
 *
 * Mark a column's numbers with `meta: { numeric: true }` so they line up to the right. Give a column that
 * can be narrow a `meta.minWidth` under the default so a table of many figures fits its card; where it is still
 * wider than its room it scrolls sideways, and a fade at the edge with more behind it says so.
 */
export function ReportTable<T>({
  rows,
  columns,
  sort,
  sortValue,
  pageSize = 10,
  getRowId,
  onRowClick,
  empty,
  label,
  compact = false,
  paging,
}: {
  rows: readonly T[];
  columns: ColumnDef<T, unknown>[];
  /** The order it opens in, e.g. `[{ id: "revenue", desc: true }]`. */
  sort?: SortingState;
  /** A column's value to sort by, when it is not the row's field of the column's id. */
  sortValue?: (row: T, columnId: string) => unknown;
  /** Rows a page; ten unless told otherwise. */
  pageSize?: number;
  getRowId?: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Said when there are no rows. */
  empty?: string;
  /** What the table is, for a screen reader. */
  label?: string;
  /** Narrower cell padding, for a table of many figures that has to fit a card on a laptop screen. */
  compact?: boolean;
  /** The report is paged by the service; absent, `rows` are all of it and the browser sorts and pages them. */
  paging?: ReportPaging;
}) {
  const t = useT();
  const local = useLocalTable(rows, { pageSize, sort, sortValue });
  const table = paging
    ? {
        data: [...rows],
        totalRows: paging.total,
        pagination: { pageIndex: paging.page, pageSize: paging.pageSize },
        onPaginationChange: (u: Updater<PaginationState>) => {
          const next =
            typeof u === "function" ? u({ pageIndex: paging.page, pageSize: paging.pageSize }) : u;
          // A new page size starts again from the first page.
          paging.onPage(next.pageSize === paging.pageSize ? next.pageIndex : 0, next.pageSize);
        },
        sorting: [] as SortingState,
        onSortingChange: () => {},
      }
    : local;
  const scroller = useRef<HTMLElement>(null);
  const edges = useScrollEdges(scroller);
  return (
    <section
      ref={scroller}
      aria-label={label}
      className={s.table}
      data-compact={compact || undefined}
      data-more-start={edges.start || undefined}
      data-more-end={edges.end || undefined}
    >
      <Suspense fallback={<RowSkeleton rows={Math.min(pageSize, Math.max(rows.length, 3))} />}>
        <DataTable
          columns={columns}
          {...table}
          stale={paging?.loading}
          emptyMessage={empty ?? t("shell.report.empty")}
          getRowId={getRowId}
          onRowClick={onRowClick}
          withOptionsMenu={false}
          flush
        />
      </Suspense>
    </section>
  );
}
