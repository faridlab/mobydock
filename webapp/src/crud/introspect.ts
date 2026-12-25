import type { ZodTypeAny } from "zod";
import { t } from "@/lib/i18n/core";
import { sentenceCase } from "@/lib/words";
import type { FieldKind, FieldMeta } from "./types";

export { sentenceCase };

/**
 * "Read the model from the schema": introspect a Zod object (the generated
 * create/update/entity schema) into a list of FieldMeta. This is what makes a
 * resource nearly config-free — columns/form/validation are all derived here.
 *
 * Note: reaches into Zod 3's internal `_def` (stable in the installed version).
 */

// biome-ignore lint/suspicious/noExplicitAny: walking Zod internals
type AnyDef = any;

function defOf(schema: ZodTypeAny): AnyDef {
  return (schema as unknown as { _def: AnyDef })._def;
}

/** Unwrap optional/nullable/default/effects wrappers down to the core type. */
function unwrap(schema: ZodTypeAny): {
  inner: ZodTypeAny;
  optional: boolean;
  defaultValue?: unknown;
} {
  let current = schema;
  let optional = false;
  let defaultValue: unknown;
  // cap iterations to stay safe against unexpected cycles
  for (let i = 0; i < 10; i++) {
    const def = defOf(current);
    const t = def?.typeName;
    if (t === "ZodOptional" || t === "ZodNullable") {
      optional = true;
      current = def.innerType;
    } else if (t === "ZodDefault") {
      optional = true; // has a default → not required
      // Zod 3 stores the default behind a thunk; capture the outermost one.
      if (defaultValue === undefined && typeof def.defaultValue === "function") {
        defaultValue = def.defaultValue();
      }
      current = def.innerType;
    } else if (t === "ZodEffects") {
      current = def.schema;
    } else {
      break;
    }
  }
  return { inner: current, optional, defaultValue };
}

function classify(
  name: string,
  inner: ZodTypeAny,
): { kind: FieldKind; enumValues?: string[]; dateOnly?: boolean; decimal?: boolean } {
  const def = defOf(inner);
  const t = def?.typeName;

  switch (t) {
    case "ZodNumber":
      return { kind: "number" };
    case "ZodUnion":
      // A decimal, money or percentage field is the generator's `decimalSchema`:
      // a string or a number in, the exact decimal string out. It is a number to
      // everyone who reads or types it, and a string only on the wire.
      return isDecimalUnion(def.options) ? { kind: "number", decimal: true } : { kind: "string" };
    case "ZodBoolean":
      return { kind: "boolean" };
    case "ZodDate":
      return { kind: "date" };
    case "ZodEnum":
      return { kind: "enum", enumValues: def.values as string[] };
    case "ZodNativeEnum":
      return { kind: "enum", enumValues: Object.values(def.values) as string[] };
    case "ZodRecord":
    case "ZodObject":
    case "ZodArray":
    case "ZodMap":
    case "ZodTuple":
      return { kind: "json" };
    case "ZodString": {
      const checks: { kind: string; value?: number }[] = def.checks ?? [];
      const dateCheck = checks.find((c) => c.kind === "datetime" || c.kind === "date");
      if (dateCheck) return { kind: "date", dateOnly: dateCheck.kind === "date" };
      const isUuid = checks.some((c) => c.kind === "uuid");
      if (isUuid) return { kind: name.endsWith("_id") ? "relation" : "uuid" };
      const maxLen = checks.find((c) => c.kind === "max")?.value ?? 0;
      const longName = /(description|note|notes|address|content|bio|remark)/i.test(name);
      if (longName || maxLen >= 200) return { kind: "text" };
      return { kind: "string" };
    }
    default:
      return { kind: "string" };
  }
}

/** Exactly a string and a number, in either order: the shape `decimalSchema` takes. */
function isDecimalUnion(options: unknown): boolean {
  if (!Array.isArray(options) || options.length !== 2) return false;
  const kinds = new Set(options.map((o: ZodTypeAny) => defOf(o)?.typeName));
  return kinds.has("ZodString") && kinds.has("ZodNumber");
}

/**
 * The upper bound a number field's schema states, or undefined.
 *
 * A native `.max()` is a check on the number itself. The generator writes its
 * bounds as refinements instead, each naming its code and limit in the issue
 * it raises (`{ code: "max", max: 5 }`, `{ code: "range", min, max }`), which
 * no static walk can see — so the field is asked about the largest number and
 * reads the limit off the refusal.
 */
function upperBound(fieldSchema: ZodTypeAny, inner: ZodTypeAny): number | undefined {
  const bounds: number[] = [];
  for (const c of (defOf(inner)?.checks ?? []) as { kind: string; value?: number }[]) {
    if (c.kind === "max" && typeof c.value === "number") bounds.push(c.value);
  }
  const probe = fieldSchema.safeParse(Number.MAX_SAFE_INTEGER);
  if (!probe.success) {
    for (const issue of probe.error.issues) {
      const params = (issue as { params?: { code?: unknown; max?: unknown } }).params;
      if ((params?.code === "max" || params?.code === "range") && typeof params.max === "number") {
        bounds.push(params.max);
      }
    }
  }
  return bounds.length ? Math.min(...bounds) : undefined;
}

/** Fields that are never shown in the form by default. */
/** Audit plumbing and surrogate keys: never a form field, never an editable cell. */
export const HIDDEN_BY_DEFAULT = new Set([
  "id",
  "metadata",
  "data",
  "created_at",
  "updated_at",
  "deleted_at",
]);

/** Derive FieldMeta[] from a Zod object schema. */
export function deriveFields(schema: ZodTypeAny): FieldMeta[] {
  const def = defOf(schema);
  // ZodObject.shape is a getter; fall back to _def.shape()
  const shape: Record<string, ZodTypeAny> =
    (schema as unknown as { shape?: Record<string, ZodTypeAny> }).shape ??
    (typeof def?.shape === "function" ? def.shape() : def?.shape) ??
    {};

  const fields: FieldMeta[] = [];
  for (const [name, fieldSchema] of Object.entries(shape)) {
    const { inner, optional, defaultValue } = unwrap(fieldSchema);
    const { kind, enumValues, dateOnly, decimal } = classify(name, inner);
    fields.push({
      name,
      kind,
      required: !optional,
      enumValues,
      relationField: kind === "relation" ? name : undefined,
      dateOnly,
      decimal,
      defaultValue,
      // `.describe()` may sit either side of `.optional()` depending on how the
      // schema was emitted, so both are read — outermost first, since that is
      // the one the author attached last.
      description: defOf(fieldSchema)?.description ?? defOf(inner)?.description,
      max: kind === "number" ? upperBound(fieldSchema, inner) : undefined,
    });
  }
  return fields;
}

/**
 * Words that carry no information about a field: articles, the connective tissue
 * of a sentence, and the vocabulary every identifier description reaches for.
 */
const HINT_NOISE = new Set([
  // "Human code", "Human-readable code": the schema's word for an identifier a
  // person types, which says nothing a label does not.
  "human",
  "readable",
  "code",
  "the",
  "a",
  "an",
  "of",
  "for",
  "this",
  "that",
  "its",
  "is",
  "are",
  "to",
  "in",
  "on",
  "by",
  "with",
  "id",
  "identifier",
  "unique",
  "record",
  "field",
  "value",
]);

/**
 * The explanation worth showing next to a field, or nothing.
 *
 * Most schema descriptions explain something a label cannot — "Header account
 * (cannot post transactions directly)", "Normal balance side (Debit or Credit)".
 * A good number only restate the field name: "Province name" over a row labelled
 * "Name" is noise, and noise on every row is what teaches people to stop reading
 * the small print. So a description has to add at least two words of its own
 * before it earns the space.
 */
/** Words that mark a description as a note between schema authors, not help for a person. */
const DEV_WORDS =
  /\b(decorator|posture|composing|denormali[sz]ed?|foreign key|fk|uuid|null|enum|snake_case|camelcase|rls|row-level|fence|adr-?\d*|verbs?|dispatcher|staleness|rotting|sticky|hand-set)\b/i;
/** Wire tokens (`gross_up`) and arrows (`missing NPWP -> surcharged`) read as code, not help. */
const DEV_MARKS = /->|\b[a-z0-9]+_[a-z0-9_]+\b/;
const DEV_NOTE = { test: (s: string) => DEV_WORDS.test(s) || DEV_MARKS.test(s) };

export function fieldHint(meta: FieldMeta): string | undefined {
  // A parenthetical written for the next developer — "(unique per unit — the
  // composing decorator's posture)", "(NULL = unbounded)" — is dropped; what is
  // left still has to earn its place below.
  // The same goes for a clause after a dash: "When it last changed stage —
  // feeds staleness views" keeps its first half.
  const text = meta.description
    ?.replace(/\s*\([^)]*\)/g, (m) => (DEV_NOTE.test(m) ? "" : m))
    .split(/\s+[—–]\s+/)
    .filter((clause, i) => i === 0 || !DEV_NOTE.test(clause))
    .join(" — ")
    .trim();
  if (!text || DEV_NOTE.test(text)) return undefined;
  const label = new Set(humanize(meta.name).toLowerCase().split(/\s+/));
  const own = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !label.has(w) && !HINT_NOISE.has(w));
  return own.length >= 2 ? text : undefined;
}

/**
 * Fields worth showing in the form (excludes json/audit fields). A `json` field named in `withInput` stays: its
 * resource gave it an input of its own (`descriptor.fields[].input`), which no generic input could be.
 */
export function formFields(
  fields: FieldMeta[],
  withInput: ReadonlySet<string> = new Set(),
): FieldMeta[] {
  return fields.filter(
    (f) => !HIDDEN_BY_DEFAULT.has(f.name) && (f.kind !== "json" || withInput.has(f.name)),
  );
}

/** The fields a resource drew an input for itself (`descriptor.fields[].input`). */
export function fieldsWithInput(d: { fields?: readonly { field: string; input?: unknown }[] }) {
  return new Set((d.fields ?? []).filter((f) => f.input).map((f) => f.field));
}

/** Fields worth using as table columns (compact scalars only, not json/long
 * text/uuid/relation — relations are better suited to the detail view). */
export function columnFields(fields: FieldMeta[]): FieldMeta[] {
  const skip: Set<FieldMeta["kind"]> = new Set(["json", "text", "uuid", "relation"]);
  return fields.filter((f) => !HIDDEN_BY_DEFAULT.has(f.name) && !skip.has(f.kind));
}

/**
 * The fields a record cannot be saved without.
 *
 * Asked of the ENTITY, never of the patch schema: in `schema.update` every field
 * is optional, because there "absent" means "leave this alone" rather than "may be
 * empty". Reading requiredness from it would report that nothing is required, and
 * every caller here is deciding whether a null may be written.
 */
export function requiredFieldsOf(d: {
  schema: { create: ZodTypeAny; update: ZodTypeAny; entity?: ZodTypeAny };
}): Set<string> {
  return new Set(
    deriveFields(d.schema.entity ?? d.schema.create)
      .filter((m) => m.required)
      .map((m) => m.name),
  );
}

/** Empty as a person means it: nothing chosen, nothing typed. A cleared select
 *  reports `null`, a cleared text input reports `""`, and a field a record never
 *  had reports `undefined` — one question, three answers. */
export function isBlank(v: unknown): boolean {
  return v == null || v === "";
}

/** "Country", "Country and Province", "Country, Province and City" — a list of
 *  field names read the way it would be spoken. */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${t("common.and")} ${names[names.length - 1]}`;
}

/**
 * A field or key name in words: `utm_source` → "UTM source", `is_visible` → "Visible", `sku_code` →
 * "SKU code". A money field drops its trailing "amount": `price_amount` reads "Price", the way a column of
 * prices is headed. Acronyms keep their spelling (`lib/words.ts`). For a stored value, use `valueWords`.
 */
export function humanize(name: string): string {
  return words(
    name
      .replace(/_id$/, "")
      // "price_amount" and "totalAmount" read "Price" and "Total"; a field called just "amount" keeps it.
      .replace(/(.)(?:_amount|Amount)$/, "$1")
      // A flag is named by what it says, not by its grammar: "is_visible" reads
      // "Visible", the way a column of yes and no answers is headed.
      .replace(/^is_(?=[a-z])/, ""),
  );
}

/**
 * A stored value (an enum member, a type name) in words: `in_transit` → "In transit", `bank_tf` → "Bank tf".
 * The grammar of a field name stays out of it, so `partial_amount` keeps its "amount" and `is_default` its
 * "is".
 */
export function valueWords(value: string): string {
  return words(value);
}

/** Spaces, acronyms and sentence case, shared by field names and values. */
function words(name: string): string {
  const spaced = name
    // A rolling window: "sold_30d" reads "Sold in 30 days".
    .replace(/_(\d+)d$/, " in $1 days")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  return sentenceCase(spaced);
}
