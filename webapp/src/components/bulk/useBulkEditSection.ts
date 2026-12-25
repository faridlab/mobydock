import { type SaveSectionInput, type SaveSectionStatus, useSaveSection } from "../save/SaveScope";
import { type BulkColumn, type BulkGroup, countChangedCells, countChangedRows } from "./bulkEdit";

/**
 * Registers a bulk-edit table with the page's save bar: it is dirty while any cell differs from the row's
 * `saved` values, and the bar's count is the changed rows (or cells, with `count: "cells"`). `extra` adds
 * changes the table cannot see (rows added or removed since the last save).
 *
 * Needs a `SaveScope` (or a `SettingsPage`) around it. The screen says how to save and how to put the rows back.
 */
export function useBulkEditSection<T>({
  groups,
  columns,
  count = "rows",
  extra = 0,
  ...section
}: Omit<SaveSectionInput, "isDirty" | "changeCount"> & {
  groups: readonly BulkGroup<T>[];
  columns: readonly BulkColumn<T>[];
  count?: "rows" | "cells";
  extra?: number;
}): SaveSectionStatus & { changes: number } {
  const own = (count === "cells" ? countChangedCells : countChangedRows)(groups, columns);
  const changes = own + extra;
  const status = useSaveSection({ ...section, isDirty: changes > 0, changeCount: changes });
  return { ...status, changes };
}
