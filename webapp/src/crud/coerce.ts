import type { ZodTypeAny } from "zod";
import { toDecimalString } from "@/generated/shared/types/decimal";
import type { FieldKind } from "./types";

/**
 * Coerce a raw input value to the wire shape for its field kind, before it goes
 * into a PATCH body. Shared by the bulk-edit modal and inline cell editing.
 * - number → `Number` (empty/null → null, so a cleared field unsets); a
 *   `decimal` one → its exact decimal string (`decimalString`), and anything
 *   that is not a decimal is left as typed for its validator to name
 * - boolean → real boolean (inputs carry "true"/"false" strings)
 * - everything else (string/text/enum/date/relation) → pass through as-is
 */
export function coerce(kind: FieldKind, value: unknown, decimal = false): unknown {
  switch (kind) {
    case "number":
      if (value === "" || value === null || value === undefined) return null;
      return decimal ? (decimalString(value) ?? value) : Number(value);
    case "boolean":
      return value === "true" || value === true;
    default:
      return value ?? "";
  }
}

/**
 * A number as the wire actually sends one.
 *
 * Postgres serialises NUMERIC/DECIMAL to JSON as a STRING so that no precision is
 * lost on the way out ("15500.0000000000"), while the schema that describes the
 * same column declares it `z.number()`. Every decimal field therefore arrives in a
 * shape its own validator rejects, before anyone has touched it.
 *
 * Returns undefined for anything that is not a number at all, so a caller can
 * leave such a value alone: replacing it with NaN would trade a message that
 * names the problem for one that does not.
 */
export function asNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * A decimal as the exact string the service reads, with the padding after the
 * point dropped ("15500.0000000000" → "15500", "0.0850" → "0.085"), or null
 * when it is not a plain decimal. Done on the digits, never through a float, so
 * a value too long for one keeps every digit.
 *
 * A trailing point ("15500.") is read as the number before it: a number input
 * hands that back mid-keystroke, and it is not a mistake anyone made.
 */
export function decimalString(value: unknown): string | null {
  const trimmed = typeof value === "string" ? value.trim() : value;
  const s =
    toDecimalString(trimmed) ??
    (typeof trimmed === "string" && /^-?\d+\.$/.test(trimmed) ? trimmed.slice(0, -1) : null);
  if (s === null) return null;
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/**
 * The same conversion across a whole form's values, for the fields the schema
 * declares numeric. Applied to what a validator is about to read, so a number
 * that arrived as a string — or one a number input hands back mid-keystroke, as
 * Mantine's does for an in-progress "15500." — is judged as the number it means.
 *
 * A `decimals` field keeps its string: the schema takes a decimal string as it
 * is and hands it on exact, so it is only tidied (`decimalString`). One that is
 * not a plain decimal at all is left for the schema to refuse in its own words.
 *
 * Returns the original object when nothing needed converting, so an untouched
 * form does not allocate a new one on every keystroke.
 */
export function normalizeNumbers<T extends Record<string, unknown>>(
  values: T,
  numeric: ReadonlySet<string>,
  decimals: ReadonlySet<string> = NONE,
): T {
  let out: Record<string, unknown> | null = null;
  for (const name of numeric) {
    const raw = values[name];
    if (typeof raw !== "string") continue;
    const next = decimals.has(name) ? decimalString(raw) : asNumber(raw);
    if (next === undefined || next === null || next === raw) continue;
    out ??= { ...values };
    out[name] = next;
  }
  return (out as T) ?? values;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Drop the blanks a form seeds into the fields the schema requires, so a field
 * left untouched is judged as ABSENT rather than as an empty value.
 *
 * The form has to seed a text or relation field with something, and `""` is the
 * only thing an input will take. But `""` is a value, and a validator judges it
 * as one: a required `z.string().uuid()` calls an empty country "Invalid uuid",
 * which describes a typo rather than the blank it actually is, and a required
 * `z.string()` with no minimum accepts `""` outright — so the field the schema
 * calls required is submitted empty and only the server ever objects.
 *
 * Handing those fields `undefined` instead makes the schema say what it already
 * means, in its own words: "Required". Nothing about which values are accepted
 * is decided here — a blank is not a value anyone typed, and every field that
 * holds one is one the schema itself marks required. Fields the schema leaves
 * optional are untouched, so an update, where absent means "leave this alone",
 * still sends exactly what was edited.
 *
 * Returns the original object when nothing needed dropping, so an untouched
 * form does not allocate a new one on every keystroke.
 */
export function dropRequiredBlanks<T extends Record<string, unknown>>(
  values: T,
  required: ReadonlySet<string>,
): T {
  let out: Record<string, unknown> | null = null;
  for (const name of required) {
    const raw = values[name];
    if (raw !== "" && raw !== null) continue;
    out ??= { ...values };
    out[name] = undefined;
  }
  return (out as T) ?? values;
}

/**
 * What a blank becomes in each optional field that cannot hold one: `null` where
 * the schema allows it, otherwise `undefined` (absent).
 *
 * The form seeds `""` into every text-like input, and for most of them that is
 * fine — an optional plain string accepts it. But an optional reference
 * (`z.string().uuid()`), timestamp or date rejects `""` as malformed, so a create
 * form could not be saved while any such field was left alone: a new job
 * application was refused until someone typed a closing date. Which fields are
 * like that is read from the schema itself — a field qualifies only when it
 * rejects `""` and accepts the stand-in — so plain text keeps sending its blank,
 * and required fields stay with `dropRequiredBlanks`, which reports them as
 * "Required".
 */
export function optionalBlankStandIns(schema: ZodTypeAny): Map<string, null | undefined> {
  const def = (schema as unknown as { _def?: { shape?: unknown } })._def;
  const shape: Record<string, ZodTypeAny> =
    (schema as unknown as { shape?: Record<string, ZodTypeAny> }).shape ??
    (typeof def?.shape === "function"
      ? (def.shape as () => Record<string, ZodTypeAny>)()
      : (def?.shape as Record<string, ZodTypeAny> | undefined)) ??
    {};
  const out = new Map<string, null | undefined>();
  for (const [name, field] of Object.entries(shape)) {
    if (field.safeParse("").success) continue;
    if (field.safeParse(null).success) out.set(name, null);
    else if (field.safeParse(undefined).success) out.set(name, undefined);
  }
  return out;
}

/**
 * Apply `optionalBlankStandIns` to a form's values: each `""` in one of those
 * fields becomes its stand-in. Returns the original object when nothing changed.
 */
export function blankOptionals<T extends Record<string, unknown>>(
  values: T,
  standIns: ReadonlyMap<string, null | undefined>,
): T {
  let out: Record<string, unknown> | null = null;
  for (const [name, standIn] of standIns) {
    if (values[name] !== "") continue;
    out ??= { ...values };
    out[name] = standIn;
  }
  return (out as T) ?? values;
}
