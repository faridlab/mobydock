import { zonedDayEnd, zonedDayStart } from "@/lib/format";
import { deriveFields } from "./introspect";
import { resolveRelation } from "./relations";
import type {
  AnyResourceDescriptor,
  FieldMeta,
  FilterSpec,
  ListFilter,
  ListFilterChoice,
  ListFilterControl,
} from "./types";

/**
 * Named filters over a list: pure logic, no React.
 *
 * A resource names the filters its readers use (`descriptor.filters`, where an empty list means none); one
 * that names none is offered the enum and date fields of its list. Each filter is chosen with a control that follows the field's kind, and
 * its choice becomes ordinary wire filters (`docs/search.md` §1), so it composes with the tabs, the search
 * and the column menus.
 */

/**
 * The value of a filter choice that means "no value": a record whose field is empty. Choosing it asks the service
 * for the records without a value (`isnull`) instead of ones equal to it. The service reads the filters together as
 * "and", so it is for a `single` filter; chosen beside other values it wins over them.
 */
export const BLANK_CHOICE = "__blank__";

/** How many filters sit in the toolbar; the rest wait behind "More filters". */
export const TOOLBAR_FILTERS = 3;

/** Pixels a character of a toolbar button's text takes, and the button's own padding, icon and gap. */
const BUTTON_CHAR_PX = 7;
const BUTTON_CHROME_PX = 54;
/** The widest a filter button grows (its CSS `max-width`). */
const BUTTON_MAX_PX = 260;
/** The space between toolbar controls. */
export const TOOLBAR_GAP = 8;

/** About how wide a toolbar button reads `text`, in pixels; a little over, so a row never spills. */
export function buttonWidth(text: string, chromePx = BUTTON_CHROME_PX): number {
  return Math.min(BUTTON_MAX_PX, text.length * BUTTON_CHAR_PX + chromePx);
}

/**
 * How many of a list's named filters fit in the toolbar's row, the rest going behind "More filters".
 *
 * `width` is the toolbar's own width and `fixed` what the rest of the row takes (search, sort, reload, the
 * menu, with their gaps). A filter that would push the row onto a second line waits behind the button that
 * holds the others, and that button's own width counts whenever any filter is left out. Never more than
 * `TOOLBAR_FILTERS`; with no width measured yet (0) that many, as before.
 */
export function toolbarFilterCount({
  width,
  fixed,
  texts,
  moreText,
}: {
  width: number;
  fixed: number;
  /** Each filter's button text, in order. */
  texts: readonly string[];
  /** The "More filters" button's text. */
  moreText: string;
}): number {
  const cap = Math.min(texts.length, TOOLBAR_FILTERS);
  if (!width) return cap;
  const free = width - fixed - TOOLBAR_GAP * 2;
  const more = buttonWidth(moreText) + TOOLBAR_GAP;
  let used = 0;
  let fit = 0;
  for (let i = 0; i < cap; i += 1) {
    used += buttonWidth(texts[i]) + TOOLBAR_GAP;
    if (used + (i + 1 < texts.length ? more : 0) <= free) fit = i + 1;
  }
  return fit;
}

/** One filter as the toolbar draws it. */
export interface FilterDef {
  field: string;
  /** A message key or text, as authored; absent, the field's own name. */
  label?: string;
  control: ListFilterControl | "text";
  meta?: FieldMeta;
  enumValues?: string[];
  /** For a reference: where its choices are read from, and the field that names each. */
  relation?: { resource: string; labelField: string };
  /** One choice at a time. */
  single?: boolean;
  /** For an enum whose values the service keeps: where they are read from (`ListFilter.choices`). */
  choices?: () => Promise<readonly ListFilterChoice[]>;
}

/**
 * What a filter is set to. `values` for a choice of several (enum, reference) or one (boolean, text);
 * `labels` beside them, for a reference, so its chip can name the records without reading them again;
 * `from` and `to` for a range (dates as `YYYY-MM-DD`, numbers as written).
 */
export interface FilterValue {
  values?: string[];
  labels?: string[];
  from?: string;
  to?: string;
}

/** The control a field's kind calls for. */
export function controlFor(d: AnyResourceDescriptor, meta: FieldMeta): FilterDef["control"] {
  if (resolveRelation(d, meta)) return "reference";
  switch (meta.kind) {
    case "enum":
      return "enum";
    case "date":
      return "date";
    case "boolean":
      return "boolean";
    case "number":
      return "number";
    default:
      return "text";
  }
}

/**
 * The filters a list offers, in order. `listed` are the fields the list shows (its `listSchema`, else its
 * columns); `skip` the fields something else already filters (the status the tabs choose).
 */
export function resolveFilters(
  d: AnyResourceDescriptor,
  listed: readonly string[],
  skip: readonly string[] = [],
): FilterDef[] {
  const metas = new Map(
    deriveFields(d.schema.entity ?? d.schema.update).map((m) => [m.name, m] as const),
  );
  const def = (
    field: string,
    label?: string,
    control?: ListFilterControl,
    own?: Pick<ListFilter, "relation" | "single" | "choices">,
  ): FilterDef | null => {
    const meta = metas.get(field);
    // A field that is not the resource's own (a related record's column) is offered when it says where its
    // choices come from.
    if (!meta && !control && !own?.relation && !own?.choices) return null;
    // Choices read from the service make a field of any kind a choice among them.
    const chosen =
      control ??
      (own?.choices ? "enum" : meta ? controlFor(d, meta) : own?.relation ? "reference" : "text");
    const relation =
      own?.relation ?? (meta && chosen === "reference" ? resolveRelation(d, meta) : undefined);
    return {
      field,
      label,
      control: chosen,
      meta,
      enumValues: meta?.enumValues,
      ...(relation ? { relation } : {}),
      ...(own?.single ? { single: true } : {}),
      ...(own?.choices ? { choices: own.choices } : {}),
    };
  };
  // A resource that names its filters gets exactly those; an empty list offers none.
  if (d.filters) {
    return d.filters
      .map((f) => def(f.field, f.label, f.control, f))
      .filter((f): f is FilterDef => f !== null);
  }
  // With the backend's own list of filterable fields (the generated list-filter schema), every one of them that a
  // control can choose: a choice, a date or number range, yes/no, a related record, or words a value contains.
  // Left out: the record's id, long text, json and an id with no related resource to choose from.
  const filterable = filterFields(d);
  const defaults: FilterDef[] = filterable
    ? filterable
        .filter((n) => !skip.includes(n) && n !== (d.idField ?? "id"))
        .map((n) => metas.get(n))
        .filter((m): m is FieldMeta => !!m && offeredByDefault(d, m))
        .map((m) => def(m.name) as FilterDef)
    : listed
        .filter((n, i, all) => all.indexOf(n) === i && !skip.includes(n))
        .map((n) => metas.get(n))
        .filter((m): m is FieldMeta => !!m && (m.kind === "enum" || m.kind === "date"))
        .map((m) => def(m.name) as FilterDef);
  // Composed onto the default: the extras lead in the resource's order (the filters it chose to show first, so its
  // toolbar stays as it named it), a default field one of them names is not repeated, and left-out fields go.
  const omit = new Set(d.filterOmit ?? []);
  const extras = (d.filterExtras ?? [])
    .map((f) => def(f.field, f.label, f.control, f))
    .filter((f): f is FilterDef => f !== null);
  const named = new Set(extras.map((f) => f.field));
  return [...extras, ...defaults.filter((f) => !omit.has(f.field) && !named.has(f.field))];
}

/** The fields the backend filters this resource's list on, in its order, when its list-filter schema is known. */
function filterFields(d: AnyResourceDescriptor): string[] | null {
  const shape = (d.schema.filter as { shape?: Record<string, unknown> } | undefined)?.shape;
  return shape && typeof shape === "object" ? Object.keys(shape) : null;
}

/** Whether a filterable field gets a filter without the resource naming it. */
function offeredByDefault(d: AnyResourceDescriptor, meta: FieldMeta): boolean {
  switch (meta.kind) {
    case "enum":
    case "date":
    case "boolean":
    case "number":
    case "string":
      return true;
    case "uuid":
    case "relation":
      return !!resolveRelation(d, meta);
    default:
      return false;
  }
}

/** True when a filter is set to something. */
export function isSet(v: FilterValue | undefined): v is FilterValue {
  return !!v && (!!v.values?.length || !!v.from || !!v.to);
}

/** A date bound on the wire: the day itself for a date column, the moment the store's day starts or ends otherwise. */
function dateBound(day: string, end: boolean, meta?: FieldMeta): string {
  if (meta?.dateOnly) return day;
  return (end ? zonedDayEnd(day) : zonedDayStart(day)).toISOString();
}

/** The wire filters one named filter adds. */
export function filterSpecs(def: FilterDef, v: FilterValue | undefined): FilterSpec[] {
  if (!isSet(v)) return [];
  const { field } = def;
  switch (def.control) {
    case "enum":
    case "reference": {
      const values = v.values ?? [];
      if (!values.length) return [];
      if (values.includes(BLANK_CHOICE)) return [{ field, op: "isnull", value: "1" }];
      return [
        values.length === 1
          ? { field, op: "eq", value: values[0] }
          : { field, op: "in", value: values.join(",") },
      ];
    }
    case "boolean":
      return v.values?.[0] ? [{ field, op: "eq", value: v.values[0] }] : [];
    case "text":
      return v.values?.[0]?.trim() ? [{ field, op: "contain", value: v.values[0].trim() }] : [];
    case "date":
      return [
        ...(v.from ? [{ field, op: "gte", value: dateBound(v.from, false, def.meta) }] : []),
        ...(v.to ? [{ field, op: "lte", value: dateBound(v.to, true, def.meta) }] : []),
      ];
    case "number":
      return [
        ...(v.from ? [{ field, op: "gte", value: v.from }] : []),
        ...(v.to ? [{ field, op: "lte", value: v.to }] : []),
      ];
  }
}

/** Words a chip needs from the screen: an enum value's word, yes and no, a date. */
export interface ChipWords {
  value: (field: string, value: string) => string;
  yes: string;
  no: string;
  date: (day: string) => string;
}

/** What a filter is set to, as its chip says it: "Paid, Shipped", "1 Mar – 5 Mar", "≥ 10". */
export function chipValue(def: FilterDef, v: FilterValue, w: ChipWords): string {
  switch (def.control) {
    case "enum":
      // Choices read from the service carry their own words.
      return v.labels?.length
        ? v.labels.join(", ")
        : (v.values ?? []).map((x) => w.value(def.field, x)).join(", ");
    case "reference":
      return (v.labels?.length ? v.labels : (v.values ?? [])).join(", ");
    case "boolean":
      return v.values?.[0] === "true" ? w.yes : w.no;
    case "text":
      return `“${v.values?.[0] ?? ""}”`;
    case "date":
    case "number": {
      const show = def.control === "date" ? w.date : (x: string) => x;
      if (v.from && v.to) return `${show(v.from)} – ${show(v.to)}`;
      return v.from ? `≥ ${show(v.from)}` : `≤ ${show(v.to ?? "")}`;
    }
  }
}
