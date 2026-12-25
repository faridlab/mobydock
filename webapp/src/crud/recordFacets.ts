import type { ColumnDef } from "@tanstack/react-table";
import { humanize } from "./introspect";
import type { FilterSpec } from "./types";

/**
 * Facet filters for the record surface: pure state algebra, no React, so the
 * one rule that matters is testable without mounting anything.
 *
 * THE RULE: one facet owns ONE `in` filter on its field. Toggling a value
 * rewrites that single spec's comma list — never a second `eq` beside it. Two
 * equality filters on the same column are ANDed by the parser, so `status=active`
 * next to `status=pending` quietly matches nothing, and a facet that empties a
 * list on first click is the kind of bug nobody reports because nobody is sure
 * it is a bug.
 *
 * Comma syntax per docs/search.md §1: `status[in]=active,pending`.
 */

/** A facet the surface offers, derived or configured. */
export interface FacetSpec {
  field: string;
  label: string;
}

const valuesOf = (filters: readonly FilterSpec[], field: string): string[] => {
  const spec = filters.find((f) => f.field === field && f.op === "in");
  return spec ? spec.value.split(",").filter(Boolean) : [];
};

/** Is this value selected in this facet? */
export function facetValueOn(
  filters: readonly FilterSpec[],
  field: string,
  value: string,
): boolean {
  return valuesOf(filters, field).includes(value);
}

/** Toggle one value, rewriting the facet's single `in` spec. */
export function toggleFacetValue(
  filters: readonly FilterSpec[],
  field: string,
  value: string,
): FilterSpec[] {
  const rest = filters.filter((f) => !(f.field === field && f.op === "in"));
  const next = valuesOf(filters, field).includes(value)
    ? valuesOf(filters, field).filter((v) => v !== value)
    : [...valuesOf(filters, field), value];
  return next.length ? [...rest, { field, op: "in", value: next.join(",") }] : rest;
}

/** Drop the facet's filter entirely (its pill's ✕). */
export function clearFacet(filters: readonly FilterSpec[], field: string): FilterSpec[] {
  return filters.filter((f) => !(f.field === field && f.op === "in"));
}

/**
 * Which columns make useful facets: a short enum, classified by the same
 * introspection that builds the columns, so a facet and its column can never
 * disagree about what the values are.
 *
 * Long enums are refused — a facet with thirty chips is a second table, and the
 * person who wants one has the column filter editor already.
 */
export function facetCandidates(
  // biome-ignore lint/suspicious/noExplicitAny: matches DataTable's own loose column typing
  columns: readonly ColumnDef<any, any>[],
  max = 2,
): FacetSpec[] {
  const out: FacetSpec[] = [];
  for (const c of columns) {
    const meta = (c.meta as { fieldMeta?: { field?: string; enumValues?: string[] } } | undefined)
      ?.fieldMeta;
    const field = meta?.field;
    const values = meta?.enumValues;
    if (!field || !values || values.length < 2 || values.length > 8) continue;
    out.push({ field, label: typeof c.header === "string" ? c.header : humanize(field) });
    if (out.length >= max) break;
  }
  return out;
}
