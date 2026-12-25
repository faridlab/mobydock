import { Box, TextInput } from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { lazy, Suspense, useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { type ServerTableAsk, useServerTable } from "@/lib/serverTable";
import { RowSkeleton } from "./page/Skeletons";

// The table engine is fetched with the first screen that draws a table, not with the first load.
const DataTable = lazy(() =>
  import("@/components/DataTable").then((m) => ({ default: m.DataTable })),
) as unknown as typeof import("@/components/DataTable").DataTable;

const NONE: ReadonlySet<string> = new Set();

/**
 * A table over one endpoint the service pages, sorts and searches: a record's history, what hangs off a record.
 * It reads through `useServerTable` and draws the list engine's own table (a phone gets cards), with a search box
 * above it when `searchLabel` is given. The loading, empty and failed states are the table's own.
 *
 * On a phone every column has a place on the card (`phoneValues`); a column's header is its label there, so write
 * headers that read on their own, and give the card's name a column with `meta: { role: "title" }`, its pill one
 * with `role: "status"`.
 *
 * Mark a column's numbers with `meta: { numeric: true }` so they line up to the right, and give a column that the
 * service can sort by an `id` it knows (`read` is told the id and the direction).
 */
export function ServerTable<T>({
  queryKey,
  read,
  columns,
  sort,
  pageSize = 10,
  enabled,
  getRowId,
  onRowClick,
  searchLabel,
  phoneValues = "all",
  fit = false,
  empty,
  emptyHint,
  errorWhat,
  label,
}: {
  /** Names the read: put in it everything the rows depend on (the record's id). */
  queryKey: readonly unknown[];
  read: (ask: ServerTableAsk) => Promise<{ rows: T[]; total: number }>;
  columns: ColumnDef<T, unknown>[];
  /** The order it opens in, e.g. `[{ id: "created_at", desc: true }]`. */
  sort?: SortingState;
  /** Rows a page; ten unless told otherwise. */
  pageSize?: number;
  enabled?: boolean;
  getRowId?: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Words of the search box, which is drawn only when this is given. */
  searchLabel?: string;
  /**
   * How many values a phone card carries beside its title and status: every column by default, since a record's
   * tab has little else to say and the money and counts are the point of it. A number keeps the columns that
   * matter most (`meta.priority`, then order) and any marked `meta.phone`, as the list screen's rows do.
   */
  phoneValues?: number | "all";
  /**
   * Leave out the columns that matter least (`meta.priority`, 3 first) until the rest fit the room the table has,
   * as a list does, instead of sliding sideways under the card's edge. The header says how many were left out
   * ("+2 columns"); pressing it shows them all, and the table then slides. Off by default.
   */
  fit?: boolean;
  /** Said when there are no rows and nothing was searched for; a search that finds nothing says so itself. */
  empty: string;
  /** Under the empty sentence: what the table is for. */
  emptyHint?: string;
  /** What the rows are, for the message a failed read gives. */
  errorWhat?: string;
  /** What the table is, for a screen reader. */
  label?: string;
}) {
  const t = useT();
  const table = useServerTable({ key: queryKey, read, pageSize, sort, enabled });
  // Columns a person asked to see by pressing the "+n columns" hint: kept even when the table must then slide.
  const [asked, setAsked] = useState<ReadonlySet<string>>(NONE);
  const everyColumn = useMemo(
    () =>
      new Set(
        columns.map((c) => c.id ?? String((c as { accessorKey?: unknown }).accessorKey ?? "")),
      ),
    [columns],
  );
  return (
    <section aria-label={label}>
      {searchLabel ? (
        <Box mb={12}>
          <TextInput
            aria-label={searchLabel}
            placeholder={searchLabel}
            leftSection={<IconSearch size={14} />}
            value={table.search}
            onChange={(e) => table.setSearch(e.currentTarget.value)}
          />
        </Box>
      ) : null}
      <Suspense fallback={<RowSkeleton rows={Math.min(pageSize, 4)} />}>
        <DataTable
          columns={columns}
          {...table.props}
          emptyMessage={table.searched ? t("table.noMatch") : empty}
          phoneValues={phoneValues}
          emptyHint={table.searched ? undefined : emptyHint}
          errorWhat={errorWhat}
          getRowId={getRowId}
          onRowClick={onRowClick}
          withOptionsMenu={false}
          fit={fit}
          shownColumns={fit ? asked : undefined}
          onShowColumns={fit ? () => setAsked(everyColumn) : undefined}
          flush
        />
      </Suspense>
    </section>
  );
}
