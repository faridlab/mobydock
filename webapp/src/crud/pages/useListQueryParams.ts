import type { ColumnFiltersState, SortingState } from "@tanstack/react-table";
import { useMemo } from "react";
import type { DateRange } from "@/components/datatable/DateRangeFilter";
import { inStoreZone } from "@/lib/format";
import type { AnyResourceDescriptor, ColumnFilterValue, FilterSpec, SortSpec } from "../types";

/**
 * Map the table's sort/filter/date-range UI state into the wire query params
 * (`SortSpec[]` + `FilterSpec[]`) that `useResourceList` sends. Kept out of the
 * page so the view stays focused on rendering.
 */
export function useListQueryParams(
  d: AnyResourceDescriptor,
  sorting: SortingState,
  columnFilters: ColumnFiltersState,
  dateRange: DateRange | null,
): { sort: SortSpec[]; filters: FilterSpec[] } {
  const dateField = d.dateFilterField ?? "created_at";

  const sort = useMemo<SortSpec[]>(
    () => sorting.map((s) => ({ field: s.id, dir: s.desc ? "desc" : "asc" })),
    [sorting],
  );

  // A reference column's id is the relation name (e.g. `provider`), but the wire
  // filter must target its FK column (`provider_id`). Map id → FK for those columns.
  const relationFkByColId = useMemo(
    () => new Map((d.includes ?? []).map((i) => [i.name, i.fk])),
    [d.includes],
  );

  const filters = useMemo<FilterSpec[]>(() => {
    const specs = columnFilters
      .map((cf) => {
        const v = cf.value as ColumnFilterValue | undefined;
        const field = relationFkByColId.get(cf.id) ?? cf.id;
        return v ? { field, op: v.op, value: v.value } : null;
      })
      .filter((f): f is FilterSpec => f !== null && f.value !== "");
    // Date-range filter → inclusive `gte` + `lte` on the resource's date column.
    // NB: we deliberately avoid `between` — backbone-orm's query-string parser doesn't
    // split the comma value for bracket ops, so `between` binds 0 params and 500s
    // (see docs/search.md). Two single-param comparisons route through the same path
    // and, for audit fields (created_at/updated_at/deleted_at), hit the metadata indexes.
    if (dateRange) {
      const fmt = (dt: Date) => inStoreZone(dt).format("YYYY-MM-DD HH:mm:ss");
      specs.push(
        { field: dateField, op: "gte", value: fmt(dateRange.start) },
        { field: dateField, op: "lte", value: fmt(dateRange.end) },
      );
    }
    return specs;
  }, [columnFilters, dateRange, dateField, relationFkByColId]);

  return { sort, filters };
}
