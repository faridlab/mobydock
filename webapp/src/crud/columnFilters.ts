import type { AnyResourceDescriptor, FieldKind } from "./types";

/**
 * Which list columns offer a filter in their header menu.
 *
 * - `"all"` (the default): every column the engine can filter offers one, and a resource takes a column back
 *   out with `columns: [{ field, filterable: false }]`. Right for a service that filters any field.
 * - `"named"`: a header filter is offered only where the resource asks for it with
 *   `columns: [{ field, filterable: true }]`. A webapp on a service that refuses filters it was not told about
 *   (it answers 400 rather than ignoring them) picks this, so a reader never builds a filter the list cannot
 *   run. The toolbar's named filters (`filters`) keep doing the filtering either way.
 *
 * Sorting and hiding a column are not affected; a column's sort follows its own `sortable` override.
 */
export type ColumnFilters = "all" | "named";

let columnFilters: ColumnFilters = "all";

/** Choose which header menus offer a filter, once at startup (`ColumnFilters`). */
export function setColumnFilters(mode: ColumnFilters): void {
  columnFilters = mode;
}

/** Which header menus offer a filter now (`setColumnFilters`). */
export const getColumnFilters = (): ColumnFilters => columnFilters;

const overrideOf = (d: AnyResourceDescriptor, field: string) =>
  d.columns?.find((c) => c.field === field);

/**
 * Whether the list column for `field` offers a filter in its header menu: the resource's own `filterable`
 * override when it gave one, else every filterable kind under `"all"` and nothing under `"named"`. A
 * structured value (`json`) has no filter the service could run.
 */
export function columnFilterable(
  d: AnyResourceDescriptor,
  field: string,
  kind: FieldKind | undefined,
): boolean {
  const own = overrideOf(d, field)?.filterable;
  if (own !== undefined) return own;
  return columnFilters === "all" && kind !== "json";
}

/**
 * Whether the list column for `field` can be sorted: the resource's own `sortable` override when it gave one,
 * else any kind but a structured value (`json`), which has no order the service can sort by.
 */
export function columnSortable(
  d: AnyResourceDescriptor,
  field: string,
  kind: FieldKind | undefined,
): boolean {
  return overrideOf(d, field)?.sortable ?? kind !== "json";
}
