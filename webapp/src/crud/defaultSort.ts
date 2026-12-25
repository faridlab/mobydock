import type { SortingState } from "@tanstack/react-table";
import type { MessageKey } from "@/lib/i18n/core";
import type { AnyResourceDescriptor, ListSort, ListTab } from "./types";

/**
 * The order a list opens in when nobody has chosen one.
 *
 * A server's own order is whatever its primary key or insertion happened to
 * be — payroll runs came back March, April, September, June; claims mixed a
 * year of dates. People read lists for what happened last, so a list with a
 * date of its own opens newest first. The first of these fields a resource has
 * wins: the date the thing happened before the date the row was written.
 */
const PREFERENCE = [
  "date",
  "expense_date",
  "check_in",
  "date_start",
  "effective_date",
  "period_start",
  "placed_at",
  "ordered_at",
  "requested_at",
  "offered_at",
  "submitted_at",
  "created_at",
] as const;

/** The list's own date, the one "newest" means: the first of `PREFERENCE` the resource has. */
export function listDateField(fieldNames: readonly string[]): string | undefined {
  const have = new Set(fieldNames);
  return PREFERENCE.find((f) => have.has(f));
}

/** The order a list opens in: the resource's `defaultSort` (none for `false`), else newest first on its own date. */
export function defaultSortFor(
  fieldNames: readonly string[],
  authored?: AnyResourceDescriptor["defaultSort"],
): SortingState {
  // `false`: the resource opens in the backend's own order, with no order asked for.
  if (authored === false) return [];
  if (authored) return [{ id: authored.field, desc: authored.dir === "desc" }];
  const field = listDateField(fieldNames);
  return field ? [{ id: field, desc: true }] : [];
}

/**
 * The order a list stands in while the reader has chosen none: the open tab's own `sort` (a queue read oldest
 * first), else the list's opening order (`defaultSortFor`).
 */
export function openingSortFor(
  fieldNames: readonly string[],
  authored?: AnyResourceDescriptor["defaultSort"],
  tab?: Pick<ListTab, "sort">,
): SortingState {
  return tab?.sort
    ? [{ id: tab.sort.field, desc: tab.sort.dir === "desc" }]
    : defaultSortFor(fieldNames, authored);
}

/**
 * The named orders the sort control offers: the resource's `sorts`, else newest and oldest on the list's own
 * date and the title A–Z, and the resource's `defaultSort` when none of those is it. Labels are message keys
 * or text, read by the control.
 */
export function sortOptions(
  d: Pick<AnyResourceDescriptor, "sorts" | "defaultSort" | "reorder">,
  fieldNames: readonly string[],
  titleField: string | undefined,
): ListSort[] {
  if (d.sorts?.length) return [...d.sorts];
  const out: ListSort[] = [];
  const date = listDateField(fieldNames);
  if (date) {
    out.push({
      id: "newest",
      label: "list.sorts.newest" satisfies MessageKey,
      field: date,
      dir: "desc",
    });
    out.push({
      id: "oldest",
      label: "list.sorts.oldest" satisfies MessageKey,
      field: date,
      dir: "asc",
    });
  }
  if (titleField && fieldNames.includes(titleField)) {
    out.push({
      id: "az",
      label: "list.sorts.az" satisfies MessageKey,
      field: titleField,
      dir: "asc",
    });
    out.push({
      id: "za",
      label: "list.sorts.za" satisfies MessageKey,
      field: titleField,
      dir: "desc",
    });
  }
  const def = d.defaultSort;
  if (def && !out.some((o) => o.field === def.field && o.dir === def.dir)) {
    // A list put in order by dragging opens in that order, and says so.
    const ordered = d.reorder?.field === def.field && def.dir === "asc";
    out.unshift({
      id: "default",
      label: ordered ? "list.sorts.ordered" : "list.sorts.default",
      field: def.field,
      dir: def.dir,
    });
  }
  return out;
}

/** The named order the list stands in, or undefined when it is sorted some other way (by a column header). */
export function currentSort(
  options: readonly ListSort[],
  sorting: SortingState,
): ListSort | undefined {
  const by = sorting[0];
  if (!by || sorting.length > 1) return undefined;
  return options.find((o) => o.field === by.id && (o.dir === "desc") === by.desc);
}
