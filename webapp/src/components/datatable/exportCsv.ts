import type { Table } from "@tanstack/react-table";
import { downloadCsv } from "@/lib/csv";

/**
 * Download what the table is currently showing as a CSV.
 *
 * "Currently showing" is meant literally: the visible data columns, in the order
 * they are on screen, for the rows of the page in hand — the list is paginated
 * on the server, so there is no other page here to export. The select and
 * row-actions columns are dropped, being furniture rather than data.
 *
 * It reads the table instance rather than the raw rows because that is what
 * knows both halves: which columns are visible right now, and how to get a
 * column's value out of a row (an accessor may be a function). It lives apart
 * from the menu that used to hold it so the two places that offer this export —
 * the table's own options menu and a screen's toolbar — cannot drift on what
 * "export" means.
 *
 * `src/lib/csv.ts` stays free of TanStack, which is why this is here and not
 * there: it is the bridge between a table instance and that pure writer.
 */
export function exportTableCsv<T>(table: Table<T>, filename: string): void {
  const cols = table
    .getVisibleLeafColumns()
    .filter((c) => c.id !== "__select" && c.id !== "__actions");
  const headers = cols.map((c) =>
    typeof c.columnDef.header === "string" ? c.columnDef.header : c.id,
  );
  const rows = table.getRowModel().rows.map((r) => cols.map((c) => r.getValue(c.id)));
  downloadCsv(filename, headers, rows);
}
