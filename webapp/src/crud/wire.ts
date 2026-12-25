// Pure list-query wire builder. Translates a resource + UI params + injected
// scope filters into backbone-orm's bracket query syntax (docs/search.md).
// React/TanStack-free so filter injection is unit-testable in isolation
// (src/crud/wire.test.ts) and the scope filter is provably un-droppable.

import { snakeToCamel } from "@/lib/casing";
import { clientIncludes, serviceIncludes } from "./relations";
import type { AnyResourceDescriptor, FilterSpec, SortSpec } from "./types";

export interface ResourceListParams {
  page: number; // 1-based
  pageSize: number;
  /** Keyset paging (docs/search.md §4b): the cursor the previous page carried.
   *  Present → the server serves a cursor walk and the response's total is
   *  "not counted" (countMode 'none'), which the range label must honour. */
  after?: string;
  before?: string;
  /** Ask the planner for an estimated total instead of counting. */
  estimate?: boolean;
  /** multi-key sort; encoded on the wire as `field[orderby]=dir` (docs/search.md §3). */
  sort?: SortSpec[];
  search?: string;
  /** per-column filters; encoded as `field[op]=value` (docs/search.md §1). */
  filters?: FilterSpec[];
  /** Fields a screen reads beyond the resource's own list columns — added to
   *  the `?fields=` projection, never replacing it. */
  fields?: string[];
  /** Read whole rows: no `?fields=` projection at all. For a screen that uses a
   *  row as a record — an edit form, a person's file, a board that joins on an
   *  id — rather than as the resource's list columns. A projected row lacks
   *  every field outside those columns, and a form saved from one writes the
   *  missing fields back as empty. */
  allFields?: boolean;
}

export interface ListWire {
  /** bracket-syntax query bits (`field[op]=value`, `include`, `fields`). */
  wire: Record<string, string>;
  /** top-level pagination/search params. */
  query: { page: number; limit: number; search?: string };
}

/**
 * The mark of a list no row can meet: two conditions on one field that share no value. No service has a word for it
 * that holds for every field, so such a list is not asked for (`readsNoRows`). It names no field, as no other
 * condition does.
 */
export const NO_ROWS: FilterSpec = { field: "", op: "in", value: "" };

export const readsNoRows = (filters: readonly FilterSpec[] | undefined): boolean =>
  filters?.some((f) => f.field === NO_ROWS.field) ?? false;

/** Serialize FilterSpecs into backbone-orm's `field[op]=value` bracket syntax
 *  (docs/search.md §1). Shared by the list wire and the relation-options fetch
 *  so the one wire format lives in a single place. */
export function filtersToWire(filters: FilterSpec[]): Record<string, string> {
  const wire: Record<string, string> = {};
  for (const f of filters) wire[`${f.field}[${f.op}]`] = f.value;
  return wire;
}

/**
 * Build the `findAll`/`getDeleted` wire for a list query.
 *
 * Sort and filters are flattened into backbone-orm's bracket syntax and handed
 * to the repository's `filters` arg, where the generated wire client appends
 * each key verbatim. We deliberately DON'T use `sortBy`/`sortOrder` — those HTTP
 * fields are deserialized but never applied by the backend (docs/search.md §3).
 *
 * `scopeFilters` (provider/user tenancy) are appended AFTER the user filters, so
 * they write the same `field[op]` keys last and thus WIN: a user-supplied
 * `provider_id[eq]=<other>` can never overwrite the injected scope filter. (The
 * backend also 403s mismatched provider_id — this is defense in depth.)
 */
export function buildListWire(
  d: AnyResourceDescriptor,
  params: ResourceListParams,
  scopeFilters: FilterSpec[] = [],
): ListWire {
  const wire: Record<string, string> = {};
  const sort = params.sort ?? [];
  if (sort.length > 1) {
    // Several keys go as one ordered comma list: separate `field[orderby]` keys
    // reach the server in key order, which is alphabetical by the time the
    // query string is built — a year-then-month sort arrived month-first.
    wire.sort = sort.map((s) => `${s.dir === "desc" ? "-" : ""}${s.field}`).join(",");
  } else {
    for (const s of sort) wire[`${s.field}[orderby]`] = s.dir;
  }
  for (const f of params.filters ?? []) {
    if (f.value !== "") wire[`${f.field}[${f.op}]`] = f.value;
  }
  // Scope filters last — they must override any user filter on the same field.
  Object.assign(wire, filtersToWire(scopeFilters));

  // Expand reference fields (`?include=`) so the rows carry the related objects —
  // but only the relations the resource's schema says the service expands: it
  // REFUSES an unknown include with a 400. The rest are resolved in the webapp
  // (their target records read by id, `useRefLookups`), so it is their FK — not
  // the relation name — that the projection below must carry.
  // Relation names go camelCase on the wire (the backend's relation keys); they
  // arrive snake_case in the row after the transport transform.
  const expanded = serviceIncludes(d);
  const includes = expanded.map((i) => snakeToCamel(i.name));
  // Rows that carry their children (`nested`) ask for them with the rows.
  if (d.nested?.include) includes.push(d.nested.include);
  if (includes.length) wire.include = includes.join(",");

  // Project only the columns the list renders (`?fields=`), from the entity's
  // hand-authored `<entity>ListSchema` (.pick) → listFields. Absent → no `fields`
  // param, so the backend returns every column. The set MUST also carry the id
  // (row identity/actions), the expanded relations' names — `fields` strips any
  // key it doesn't list, including hydrated relations, so an omitted relation
  // name would blank out its include column — and the FKs of the client-resolved
  // includes, whose ids the webapp reads the labels from.
  if (d.listFields?.length && !params.allFields) {
    const projection = new Set<string>([snakeToCamel(d.idField ?? "id")]);
    for (const f of d.listFields) projection.add(snakeToCamel(f));
    for (const i of expanded) projection.add(snakeToCamel(i.name));
    // The children's relation, or the projection would strip them from every row.
    if (d.nested?.include) projection.add(d.nested.include.split(".")[0] as string);
    for (const i of clientIncludes(d)) projection.add(snakeToCamel(i.fk));
    // The audit stamps: every list shows when a row last changed, and without
    // them in the projection that column read "—" on every row.
    projection.add("metadata");
    // Editable cells must carry a value to seed their editor — keep their fields
    // in the projection even if they aren't list columns.
    for (const f of d.editableFields ?? []) projection.add(snakeToCamel(f));
    for (const f of params.fields ?? []) projection.add(snakeToCamel(f));
    wire.fields = [...projection].join(",");
  }

  return {
    wire,
    query: {
      page: params.page,
      limit: params.pageSize,
      search: params.search,
      ...(params.after ? { after: params.after } : {}),
      ...(params.before ? { before: params.before } : {}),
      ...(params.estimate ? { estimate: true } : {}),
    },
  };
}
