/**
 * The seam between the design surface and the real backend.
 *
 * Every screen speaks two shapes: `ResourceDef` (what a list is
 * called and which columns it shows) and `SeedRecord` (one row: a name, a
 * subtitle, its column values, a status, a timestamp). They were written for the
 * fixtures in `catalog.ts`. This module produces the same two shapes from the
 * generated layer and the live API instead, so the screens themselves do not
 * change — they keep rendering a `ResourceDef` and a list of `SeedRecord`, and
 * stop caring where either came from.
 *
 * Nothing here is authored per entity. A menu entry carries a registry key; the
 * key resolves to the descriptor that `src/resources/index.ts` built from the
 * generated Zod schema and repository, and everything below is read off that
 * descriptor: the labels, the field kinds, which field titles a record, which
 * columns a list shows. Adding a resource to the product's menu is therefore the whole
 * job — there is no second place to register it.
 *
 * Fetching goes through `src/crud/hooks.ts`, the same TanStack Query layer the
 * schema-driven admin uses, so these lists share its cache, deduplication, and
 * offline behaviour rather than opening a second data path.
 */

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useCallerGrants } from "@/auth/callerGrants";
import { fieldLabel, givenFieldLabel, valueWord } from "@/crud/fieldLabels";
import { callerCanRead } from "@/crud/fieldPermissions";
import { applyFormat } from "@/crud/formatTokens";
import { useResourceItem, useResourceList } from "@/crud/hooks";
import { identityFields, pictureOf } from "@/crud/identity";
import { columnFields, deriveFields } from "@/crud/introspect";
import { resourceLabels } from "@/crud/labels";
import { fromPaginated, type PageResponse } from "@/crud/paging";
import { isRawField } from "@/crud/rawFields";
import { getResource } from "@/crud/registry";
import { clientIncludes, clientRefSpecs } from "@/crud/relations";
import type { AnyResourceDescriptor, FieldMeta, FilterSpec, SortSpec } from "@/crud/types";
import { useRefLookups } from "@/crud/useRefLookups";
import type { ResourceDef, SeedRecord } from "@/data/types";
import { camelToSnake } from "@/lib/casing";
import { isMoneyField } from "@/lib/currency";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatRelative,
} from "@/lib/format";
import { type MessageKey, t, useLocale } from "@/lib/i18n";
import { percentScaleOf, toPercent } from "@/lib/percent";
import { findItem } from "@/menu";

/** A row as it arrives from the API: snake_case, bridged by `src/lib/api`. */
type ApiRow = Record<string, unknown>;

// ── Choosing which fields become which part of a row ────────────────────────
//
// A `SeedRecord` has exactly five visible slots, so a schema of forty fields has
// to be reduced to five. The rules below pick them by role. They are heuristics
// and they are meant to be: the alternative is authoring column choices for 127
// resources by hand, and the generated schema already carries enough to do
// better than an arbitrary first-five.

/** Fields that identify a record but never make a good column of their own. */
const IDENTIFIERS = ["code", "number", "reference", "slug", "email", "username"];

/** Bookkeeping columns no list should spend one of its three cells on. */
const HOUSEKEEPING =
  /^(id|.*_id|created_at|updated_at|deleted_at|created_by|updated_by|metadata|org_unit_id|company_id)$/;

/** True when a field reads as a lifecycle status rather than ordinary data. */
const isStatusField = (f: FieldMeta): boolean =>
  f.kind === "enum" && /^(status|state|stage|phase)$/.test(f.name);

/**
 * Render one API value as the string a cell shows.
 *
 * Formatting follows the field's declared kind rather than the value's runtime
 * type, so an amount stays an amount when it arrives as a string, and reuses
 * `src/lib/format` so screens match the rest of the admin's locale handling.
 */
function display(value: unknown, meta?: FieldMeta, resource?: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? t("common.yes") : t("common.no");

  switch (meta?.kind) {
    case "date":
      // A timestamp keeps its time; a plain date stays a date.
      return meta.dateOnly === false ? formatDateTime(String(value)) : formatDate(String(value));
    case "number":
      // A rate kept in basis points reads as the percent it is: 1250 is "12,5%".
      if (percentScaleOf(meta.name) === "bps") return `${formatNumber(toPercent(value, "bps"))}%`;
      // Money reads with its currency, as on the record and in every other table.
      return isMoneyField(meta.name) ? formatCurrency(Number(value)) : formatNumber(Number(value));
    case "enum":
      // Enum values arrive as wire tokens ("in_progress"); they read in the same
      // words the record band and its road use.
      return valueWord(resource, meta.name, value);
    default:
      break;
  }

  if (Array.isArray(value)) return value.length ? `${value.length} items` : "—";
  if (typeof value === "object") return "—";
  return String(value);
}

/**
 * The text of one plain cell: the resource's own format for the field when it yields text, else the
 * reading the field's kind calls for. The record applies the same format, so a raw code such as `same_ip`
 * cannot read "Same IP" on the record and "Same ip" in the list.
 */
function cellText(field: string, row: ApiRow, plan: FieldPlan): string {
  const spec = plan.formats?.[field];
  if (spec !== undefined) {
    const out = applyFormat(spec, row[field], row);
    if ((typeof out === "string" && out !== "") || typeof out === "number") return String(out);
  }
  return display(row[field], plan.metas[field], plan.resource);
}

/** The fields a list should show, in the order it should show them. */
interface FieldPlan {
  /** The field the title column sorts and filters on. */
  label: string;
  /**
   * Title candidates, best first, `label` included.
   *
   * A single title field is not enough. `Company` declares `trade_name`, which is
   * nullable and empty on most real rows — so every company would be titled by a
   * fragment of its uuid while `legal_name` sat unused two fields away. The row
   * mapper walks this list and takes the first field that actually has a value.
   */
  titles: string[];
  sub?: string;
  status?: string;
  cells: string[];
  /**
   * The resource's authored display formats, so a list cell reads as its record does. Only a format that
   * yields text applies here: a cell is a string, and a format that returns markup keeps the plain reading.
   */
  formats?: AnyResourceDescriptor["formats"];
  /** The resource the plan is for, so an enum cell reads in the resource's own words. */
  resource?: string;
  metas: Record<string, FieldMeta>;
  /**
   * Cells that are foreign keys, by field name, with the expansion that names
   * them. A FK's own value is a uuid, which says nothing on a list; the row
   * carries the related record beside it — hydrated by the service via
   * `?include=` where their module declares the relation, read by id in the
   * webapp otherwise (`client`) — so the cell reads that object's label instead.
   * Absent for an ordinary field.
   */
  refs: Record<
    string,
    {
      relation: string;
      label: string;
      resource: string;
      /** True when the webapp resolves this one: `?include=` cannot, so an
       * unresolved read falls back to the raw id rather than a dash. */
      client: boolean;
    }
  >;
  /** The resource's own naming (`descriptor.identity`), tried before the derived one. */
  identity?: AnyResourceDescriptor["identity"];
  /** What one record is called: the title of a row that leaves every title field empty. */
  noun?: string;
}

/** Reads as a human name for the record rather than a code or a flag. */
const NAME_LIKE = /(^|_)(name|title|label|subject)$/;

/** What one record of the resource is called, or nothing for a descriptor that carries no names. */
function nounOf(d: AnyResourceDescriptor): string | undefined {
  try {
    return resourceLabels(d).singular;
  } catch {
    return undefined;
  }
}

/** Exported for `live.seam.test.ts`, which checks the mapping against real
 *  API payloads; the screens reach it through `useLiveResource`. */
export function planFields(d: AnyResourceDescriptor): FieldPlan {
  // Same derivation the schema-driven admin uses for its own tables, so a
  // resource's fields mean the same thing on both surfaces.
  // A field the caller lacks the permission to read is dropped BEFORE any role
  // is chosen: the service redacts it to null, so neither a cell nor a title
  // candidate (nor a reference resolved through it) can honestly use it.
  const fields = deriveFields(d.schema.entity ?? d.schema.update).filter((f) =>
    callerCanRead(d, f.name),
  );
  const metas = Object.fromEntries(fields.map((f) => [f.name, f])) as Record<string, FieldMeta>;
  const has = (n: string) => n in metas;
  const names = fields.map((f) => f.name);

  // Resolved before the title candidates, so the status can be kept out of them:
  // a row titled by its own status would print the same word twice, once as the
  // heading and once in the pill beside it.
  // An authored status field wins, and `false` says the resource has none, so
  // the first enum is not promoted to one (an employee's gender).
  const authoredStatus = d.identity?.status;
  const status =
    authoredStatus === false
      ? undefined
      : authoredStatus && has(authoredStatus)
        ? authoredStatus
        : (fields.find(isStatusField)?.name ?? fields.find((f) => f.kind === "enum")?.name);

  // Title candidates, in order of how well each survives contact with real rows.
  // A required field beats a nullable one because a nullable one is absent on
  // some rows, and a title that vanishes per record is worse than a plainer one
  // that never does. Among required fields, one that reads as a name wins.
  const words = fields.filter((f) => f.kind === "string" || f.kind === "text");
  const declared = d.labelField && has(d.labelField) ? [d.labelField] : [];
  const titles = [
    ...declared.filter((n) => metas[n]?.required),
    ...words.filter((f) => f.required && NAME_LIKE.test(f.name)).map((f) => f.name),
    ...words.filter((f) => f.required).map((f) => f.name),
    ...declared,
    ...words.filter((f) => NAME_LIKE.test(f.name)).map((f) => f.name),
    ...words.map((f) => f.name),
    // Line and join rows — a payroll entry, a depreciation entry, a UoM
    // conversion — carry no words at all: they are foreign keys, amounts, and
    // dates. Titling them by a period or an amount says what the row is; titling
    // them by a uuid says nothing, so any compact scalar beats falling through.
    ...columnFields(fields)
      .filter((f) => f.kind === "date" || f.kind === "number" || f.kind === "enum")
      .map((f) => f.name),
  ].filter(
    (n, i, a) =>
      a.indexOf(n) === i && n !== status && !HOUSEKEEPING.test(n) && !isRawField(d, n, names),
  );

  const label = titles[0] ?? fields[0]?.name ?? "id";

  const sub = IDENTIFIERS.find((n) => has(n) && n !== label);

  const taken = new Set([label, sub, status].filter(Boolean) as string[]);
  // What the resource's own title and subtitle already say is not said again as a column. A relation they
  // read (`customer`) takes its key's column (`customer_id`) with it.
  for (const read of identityFields(d.identity)) {
    if (has(read)) taken.add(read);
    for (const inc of d.includes ?? []) if (inc.name === read) taken.add(inc.fk);
  }
  // `columnFields` drops what never belongs in a narrow cell — json blobs, long
  // text, raw uuids, relation objects — leaving the compact scalars.
  const compact = new Set(columnFields(fields).map((f) => f.name));

  // A foreign key the resource asks to expand is the exception to both filters
  // above: `columnFields` drops it for being a uuid and HOUSEKEEPING drops it for
  // ending in `_id`, but the row does not carry a uuid for it — it carries the
  // related record. "Aceh / Indonesia" is what the two filters were protecting the
  // list from, and dropping it left a province list that could not say which
  // country a province is in.
  const refs: FieldPlan["refs"] = {};
  const clientFks = new Set(clientIncludes(d).map((i) => i.fk));
  for (const inc of d.includes ?? []) {
    if (has(inc.fk))
      refs[inc.fk] = {
        relation: inc.name,
        label: inc.label,
        resource: inc.resource,
        client: clientFks.has(inc.fk),
      };
  }
  // A key the list cannot name, a version counter or a morph type is plumbing (`rawFields.ts`): it stays
  // out of the columns, authored or not, unless the resource names it in `rawFields`.
  const eligible = (n: string) =>
    has(n) &&
    !taken.has(n) &&
    !isRawField(d, n, names, (k) => k in refs) &&
    (n in refs || d.rawFields?.includes(n) || (compact.has(n) && !HOUSEKEEPING.test(n)));

  // `listFields` is the authored column choice for this resource: someone decided
  // those columns identify a record, so all of them are shown, in that order. Only
  // the fallback — schema order, for a resource that authored nothing — is capped,
  // because there the order is arbitrary and a forty-field entity would otherwise
  // render forty columns.
  const authored = d.listFields?.length ? d.listFields.filter(eligible) : null;
  const shown =
    authored ??
    fields
      .map((f) => f.name)
      .filter(eligible)
      .slice(0, 3);
  // A column that starts hidden (`columns[].defaultHidden`) is planned whether or not the list names its field,
  // so "Choose columns" can offer it; it comes after the columns the list shows.
  const offered = (d.columns ?? [])
    .filter((c) => c.defaultHidden && !c.hidden && eligible(c.field) && !shown.includes(c.field))
    .map((c) => c.field);
  const cells = [...shown, ...offered];

  return {
    label,
    titles,
    sub,
    status,
    cells,
    metas,
    refs,
    identity: d.identity,
    formats: d.formats,
    resource: d.name,
    noun: nounOf(d),
  };
}

/** An authored name for a row, or undefined when it has none for this row (so
 *  the derived one stands). A throwing formatter is treated the same way: a
 *  missing include must not take the list down. */
function authored(
  fn: ((row: ApiRow) => string | undefined) | undefined,
  row: ApiRow,
): string | undefined {
  if (!fn) return undefined;
  try {
    const v = fn(row);
    return v?.trim() ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A row with the references its service did not expand filled in from records
 * looked up by id. A relation the resource's module does not declare cannot be
 * expanded by `?include=` — and the service refuses the attempt — so a
 * reference column would read "—" on every row: an applications list that could
 * not say whose application a row was. The lookup is one `id[in]` read per
 * referenced resource for the page on screen (`useRefLookups`); a relation the
 * service did expand is left as it came.
 */
export function withResolvedRefs(
  row: ApiRow,
  plan: FieldPlan,
  lookups: ReadonlyMap<string, ReadonlyMap<string, Record<string, unknown>>>,
): ApiRow {
  let out: ApiRow | null = null;
  for (const [fk, ref] of Object.entries(plan.refs)) {
    if (row[ref.relation] != null) continue;
    const id = row[fk];
    if (typeof id !== "string" || !id) continue;
    const found = lookups.get(fk)?.get(id);
    if (!found) continue;
    out ??= { ...row };
    out[ref.relation] = found;
  }
  return out ?? row;
}

/**
 * The facts a resource reads from elsewhere for these rows (`descriptor.enrich`), by row id: read once per set of
 * rows and cached, so paging back costs nothing. A failed read gives none, and the rows are drawn as they came.
 */
function useRowFacts(
  d: AnyResourceDescriptor | undefined,
  rows: readonly ApiRow[],
): Record<string, Record<string, unknown>> | undefined {
  const ids = rows.map((r) => String(r.id)).join(",");
  const query = useQuery({
    queryKey: [d?.name, "row-facts", ids],
    enabled: Boolean(d?.enrich && rows.length),
    staleTime: 30_000,
    retry: false,
    queryFn: () => (d?.enrich ? d.enrich(rows) : Promise.resolve({})),
  });
  return query.data;
}

/** A row with the facts read for it merged in; the row itself when there are none. */
export function withFacts(
  row: ApiRow,
  facts: Readonly<Record<string, Record<string, unknown>>> | undefined,
): ApiRow {
  const extra = facts?.[String(row.id)];
  return extra ? { ...row, ...extra } : row;
}

/**
 * The fields a row is named by — its title (and the next in line, for a row that
 * left the first empty), its subtitle and its status. A list that projects only
 * its columns (`listFields`) still asks for these, or a row arrives without the
 * field that names it and is titled by whatever came along ("IDR").
 */
export function namingFields(plan: FieldPlan): string[] {
  return [...plan.titles.slice(0, 2), plan.sub, plan.status].filter(
    (f, i, all): f is string => typeof f === "string" && all.indexOf(f) === i,
  );
}

/**
 * The fields a record's band already says: the one its title was read from, its
 * subtitle and its status. The facts under the name leave these out, or a lead
 * reads "Lead name" beside the same name and "Status" beside the same pill. A
 * resource that authors its own title or subtitle says the fields those read
 * (`identityFields`), so a promotion titled by its name does not list "Name" too.
 */
export function fieldsTheBandSays(plan: FieldPlan, row: ApiRow): Set<string> {
  const said = new Set<string>(identityFields(plan.identity));
  if (!plan.identity?.title) {
    const title = plan.titles.find((f) => row[f] !== null && row[f] !== undefined && row[f] !== "");
    if (title) said.add(title);
  }
  if (plan.sub && !plan.identity?.subtitle) said.add(plan.sub);
  if (plan.status) said.add(plan.status);
  return said;
}

/** A uuid, or the first segment of one (with or without an ellipsis): what nobody can read a record by. */
const ID_FRAGMENT =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?=\d*[a-f])(?=[a-f]*\d)[0-9a-f]{8}…?)$/i;

/**
 * The line under a name when the resource wrote none: the code, number or slug the row carries. A value that is
 * only an id (a key found under a code's name) is no line at all, never "01a1c50a" under every row; a resource
 * that wants a line writes its own (`identity.subtitle`).
 */
function derivedSub(text: string): string {
  return ID_FRAGMENT.test(text.trim()) ? "" : text;
}

/** Turn one API row into the row shape every screen renders. */
export function toSeedRecord(row: ApiRow, plan: FieldPlan): SeedRecord {
  const id = String(row.id ?? "");
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  const updatedAt = (meta.updated_at ?? row.updated_at ?? meta.created_at ?? row.created_at) as
    | string
    | undefined;

  // One cell per planned column, in the same order — the table builds its columns
  // from the same list, so the two stay aligned without padding.
  const cells = plan.cells.map((field) => {
    const ref = plan.refs[field];
    if (!ref) return cellText(field, row, plan);
    // The expansion arrives under the relation name beside the FK. It is absent
    // when the row's FK is null, or when the include or the read by id did not
    // resolve (a refused or unanswered read). Either way the cell has no name to
    // show, and a fragment of a uuid tells a reader nothing a dash does not.
    const related = row[ref.relation] as Record<string, unknown> | null | undefined;
    // A hydrated include keeps the service's camelCase keys; a record looked up
    // by id (`withResolvedRefs`) went through the casing bridge and is snake_case.
    if (related) return display(related[ref.label] ?? related[camelToSnake(ref.label)]);
    return "—";
  });

  // Walk the title candidates for one that this row actually filled in, and
  // only give up to the id when none of them did.
  const titleField = plan.titles.find((f) => {
    const v = row[f];
    return v !== null && v !== undefined && v !== "";
  });

  return {
    id,
    // The record itself, so a cell can be edited: the display strings below have
    // already lost the value an editor needs (a date read as "9 days ago", a FK
    // read as its related name).
    raw: row,
    // A record with nothing to title it still has to be clickable, so it is
    // titled by what it is ("Payment") with a dash beneath, never by a fragment
    // of its id, which no reader can tell from the next one.
    name:
      authored(plan.identity?.title, row) ??
      (titleField
        ? display(row[titleField], plan.metas[titleField], plan.resource)
        : (plan.noun ?? "—")),
    sub:
      authored(plan.identity?.subtitle, row) ??
      (plan.sub
        ? derivedSub(display(row[plan.sub], plan.metas[plan.sub], plan.resource))
        : titleField
          ? ""
          : "—"),
    cells,
    // A resource that says it has no status gets none, rather than a pill
    // reading "Active" about a record that has no such thing.
    status: plan.status
      ? (authored(plan.identity?.statusWord, row) ??
        display(row[plan.status], plan.metas[plan.status], plan.resource))
      : plan.identity?.status === false
        ? ""
        : t("list.status.active"),
    updated: updatedAt ? formatRelative(updatedAt) : "—",
    picture: pictureOf(plan.identity, row),
    tag: authored(plan.identity?.tag, row),
  };
}

// ── Resource definition ─────────────────────────────────────────────────────

export interface LiveResource {
  def: ResourceDef;
  descriptor: AnyResourceDescriptor;
  plan: FieldPlan;
  /**
   * Status chip label → the enum token the API filters on.
   *
   * Chips read as prose ("In Progress") while the column stores a wire token
   * ("in_progress"). Filtering by the label would match nothing, so the pairing
   * is kept here rather than reconstructed by un-prettifying a label — that
   * round trip is lossy the moment an enum contains an underscore of its own.
   */
  statusValues: Record<string, string>;
}

/**
 * Resolve a menu entry to everything the screens need to render it.
 *
 * Returns null when the group or key is not in the menu, or when the key names
 * no registered resource — the screens already handle a missing resource by
 * showing their "unknown list" state, so a stale link degrades rather than
 * throwing.
 */
export function useLiveResource(groupId: string, key: string | null): LiveResource | null {
  // Subscribed so the plan's field-permission gating re-derives when the
  // signed-in caller's grants change (planFields reads the same store).
  const grants = useCallerGrants((s) => s.grants);
  // The names follow the interface's language.
  const locale = useLocale();
  // biome-ignore lint/correctness/useExhaustiveDependencies: planFields gates fields on the grants store; the names follow the language
  return useMemo(() => {
    if (!key) return null;
    const item = findItem(groupId, key);
    const descriptor = getResource(key);
    if (!item || !descriptor) return null;

    const plan = planFields(descriptor);
    const humanCell = (n: string) => titleOf(n, descriptor, plan);
    const names = resourceLabels(key, locale);

    const def: ResourceDef = {
      id: key,
      // One name per screen (`crud/labels.ts`): the product's rename, else the schema's forms, so the title,
      // "New …", the search box and "no … match" all say the same thing the sidebar does.
      label: names.menu,
      noun: names.singular,
      plural: names.plural,
      search: names.search,
      // No line under the title by default: "Widgets in Shop." restated the sidebar. A resource may give one.
      blurb: descriptor.blurb ? t(descriptor.blurb as MessageKey) : "",
      subLabel: plan.sub ? humanCell(plan.sub) : t("list.reference"),
      cols: plan.cells.map(humanCell),
      // Drives the status chips above the list. Empty when the schema declares
      // no status enum, in which case the screens show only "All".
      statuses: plan.status
        ? (plan.metas[plan.status]?.enumValues ?? []).map((v) =>
            valueWord(plan.resource, plan.status, v),
          )
        : [],
    };

    const statusValues = Object.fromEntries(
      (plan.status ? (plan.metas[plan.status]?.enumValues ?? []) : []).map((v) => [
        valueWord(plan.resource, plan.status, v),
        v,
      ]),
    );

    return { def, descriptor, plan, statusValues };
  }, [groupId, key, grants, locale]);
}

/** Column heading for a field — an authored override if the resource has one.
 *  A reference column is headed by what it points at ("Country"), not by the key
 *  that points there ("Country Id"), because the cell under it shows a country. */
function titleOf(field: string, d: AnyResourceDescriptor, plan: FieldPlan): string {
  const override = d.columns?.find((c) => c.field === field)?.header;
  if (override) return override;
  // A word given for the key itself (`customer_id`) wins over one given for what it points at (`customer`).
  return givenFieldLabel(d, field) ?? fieldLabel(d, plan.refs[field]?.relation ?? field);
}

/** Wire token → the label shown on a status chip. Mirrors `display`'s enum case
 *  so a chip and the cell it filters read identically. */
// ── Rows ────────────────────────────────────────────────────────────────────

/** The page's filter panel operators, in backbone's bracket keywords. Unknown
 *  keywords are dropped silently by the parser, so the mapping is explicit and
 *  anything unmapped is simply not sent (docs/search.md §1). */
const OPERATOR_WIRE: Record<string, string> = {
  contains: "contain",
  is: "eq",
  "is not": "ne",
  "starts with": "startwith",
  "is empty": "isnull",
  "is not empty": "isnotnull",
};

export interface LiveListParams {
  page: number;
  pageSize: number;
  /** A cursor from the previous page: the walk's position, at any depth. */
  after?: string;
  search?: string;
  sort?: SortSpec[];
  filters?: FilterSpec[];
  /** Read the soft-deleted rows instead of the live ones. */
  trashed?: boolean;
}

export interface LiveList {
  rows: SeedRecord[];
  total: number;
  /** The page as the pager reads it — counted or not, and where it continues. */
  counted?: PageResponse;
  isLoading: boolean;
  isFetching: boolean;
  /**
   * The rows on screen belong to another view (the page, search or filters before this one) while this one
   * loads. A re-read of the same view (after a save) keeps its rows and is not this.
   */
  isPlaceholderData: boolean;
  error: Error | null;
  /** Offline, and no copy of this page was kept: the empty list is not the list being empty. */
  unavailableOffline: boolean;
  /**
   * Ask the server for this same page again — the search, sort, filters, page
   * and page size currently on screen. It is a re-read of the list as it
   * stands, not a reset of it: nothing about the query changes, so the row
   * anyone is looking at stays where it is.
   */
  refetch: () => void;
}

/**
 * Fetch one page of a resource.
 *
 * Paging, sorting, searching, and filtering all happen on the server. The
 * fixture screens did this in memory because the fixtures were in memory; a real
 * list of any size cannot be filtered client-side without lying about its totals,
 * so the page's controls map onto the query instead.
 */
export function useLiveList(resource: LiveResource, params: LiveListParams): LiveList {
  const query = useResourceList(
    resource.descriptor,
    {
      page: params.page,
      pageSize: params.pageSize,
      after: params.after,
      search: params.search || undefined,
      sort: params.sort,
      filters: params.filters,
      // A large list's total is the planner's estimate; a small one is counted exactly.
      estimate: true,
      // Whatever columns the list projects, the row still carries what names it.
      fields: namingFields(resource.plan),
    },
    // Trash reads a different endpoint, not a filter on the same one, so it
    // travels beside the query params rather than inside them.
    { trashed: params.trashed ?? false },
  );

  // The references this page's rows point at that the service cannot expand
  // (their FK ids are read from the target resource's own route, one batched
  // `id[in]` per resource); a relation the service hydrates is left as it came.
  const data = (query.data?.data ?? []) as ApiRow[];
  const refSpecs = useMemo(() => clientRefSpecs(resource.descriptor), [resource]);
  const lookups = useRefLookups(refSpecs, data);
  const facts = useRowFacts(resource.descriptor, data);

  const rows = useMemo(
    () =>
      data.map((r) =>
        toSeedRecord(withResolvedRefs(withFacts(r, facts), resource.plan, lookups), resource.plan),
      ),
    [data, resource, lookups, facts],
  );

  const counted = useMemo(() => (query.data ? fromPaginated(query.data) : undefined), [query.data]);

  return {
    rows,
    total: query.data?.total ?? 0,
    counted,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isPlaceholderData: query.isPlaceholderData,
    error: (query.error as Error | null) ?? null,
    unavailableOffline: query.data === undefined && query.fetchStatus === "paused",
    // TanStack refetches the key this hook is already mounted on, so the reply
    // replaces the page in hand. Handed on as a bare `() => void` because a
    // toolbar button has no use for the result, and the wider return type would
    // pull TanStack's generics into every screen that reads a list.
    refetch: () => {
      void query.refetch();
    },
  };
}

/** Translate one filter-panel condition into a wire filter. */
export function toFilterSpec(field: string, op: string, value: string): FilterSpec | null {
  const wireOp = OPERATOR_WIRE[op];
  if (!wireOp) return null;
  // `isnull` / `isnotnull` carry no real value — the parser wants a placeholder.
  const wireValue = wireOp.startsWith("isnull") || wireOp === "isnotnull" ? "1" : value;
  return { field, op: wireOp, value: wireValue };
}

/** Map a screen's synthetic column id ("name", "sub", "c0") to a real field. */
export function fieldOf(id: string, plan: FieldPlan): string | null {
  if (id === "name") return plan.label;
  if (id === "sub") return plan.sub ?? null;
  if (id === "status") return plan.status ?? null;
  const m = id.match(/^c(\d+)$/);
  return m ? (plan.cells[Number(m[1])] ?? null) : null;
}

// ── A single record ─────────────────────────────────────────────────────────

export interface LiveRecord {
  /** The raw API row, for the detail screen's field list. */
  row: ApiRow | null;
  /** The same record reduced to the row shape, for headers and breadcrumbs. */
  record: SeedRecord | null;
  isLoading: boolean;
  error: Error | null;
  /** Read the record again — the retry a failed load offers. */
  refetch: () => void;
}

/** Fetch one record by id. The resource may be null — the breadcrumb asks for
 *  the record on screen from outside the page that knows which one that is. */
export function useLiveRecord(
  resource: Pick<LiveResource, "descriptor" | "plan"> | null,
  id?: string,
): LiveRecord {
  const query = useResourceItem(resource?.descriptor, id);
  const one = useMemo(() => (query.data ? [query.data as ApiRow] : []), [query.data]);
  const facts = useRowFacts(resource?.descriptor, one);
  const row = useMemo(
    () => (query.data ? withFacts(query.data as ApiRow, facts) : null),
    [query.data, facts],
  );

  const record = useMemo(() => {
    if (!row || !resource) return null;
    return toSeedRecord(row, resource.plan);
  }, [row, resource]);

  return {
    row,
    record,
    isLoading: query.isLoading,
    error: (query.error as Error | null) ?? null,
    refetch: query.refetch,
  };
}

export type { FieldPlan };
