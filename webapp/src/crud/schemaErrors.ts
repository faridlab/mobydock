import { toNestErrors } from "@hookform/resolvers";
import type { FieldError, FieldValues, Resolver } from "react-hook-form";
import type { ZodTypeAny } from "zod";
import { zodIssueText } from "@/lib/errorText";
import {
  blankOptionals,
  dropRequiredBlanks,
  normalizeNumbers,
  optionalBlankStandIns,
} from "./coerce";
import { deriveFields } from "./introspect";

/**
 * A form's values checked against a generated schema, the way the engine's own
 * form checks them — numbers read from what was typed, a required field left
 * blank reported as missing, an optional one left blank sent as cleared — so a
 * hand-laid form (a desk's settings drawer) validates by the schema, not by
 * rules of its own that can drift from it.
 *
 * Returns the problems by field name, or null when the values pass. `wording`
 * puts a screen's own sentence on a field's problem; the rule stays the
 * schema's.
 */
export function schemaFieldErrors(
  schema: ZodTypeAny,
  values: Record<string, unknown>,
  wording: Record<string, string> = {},
): Record<string, string> | null {
  const metas = deriveFields(schema);
  const numeric = new Set(metas.filter((m) => m.kind === "number").map((m) => m.name));
  const decimals = new Set(metas.filter((m) => m.decimal).map((m) => m.name));
  const required = new Set(metas.filter((m) => m.required).map((m) => m.name));
  const prepared = blankOptionals(
    dropRequiredBlanks(normalizeNumbers(values, numeric, decimals), required),
    optionalBlankStandIns(schema),
  );
  const parsed = schema.safeParse(prepared);
  if (parsed.success) return null;
  const out: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? "");
    if (!field || out[field]) continue;
    out[field] = wording[field] ?? zodIssueText(issue, prepared);
  }
  return Object.keys(out).length ? out : null;
}

/**
 * A form resolver over a generated schema, its errors worded by the shared
 * error table (`@/lib/errorText`) rather than by whichever layer raised them —
 * so a blank required field reads "This field is required" whether the
 * generated check or Zod's own type check caught it.
 *
 * `prepare` shapes what was typed into what the schema reads (numbers from
 * text, blanks as absent); the values handed back on success are the parsed
 * ones, as `zodResolver` hands them back. The first problem per field is kept.
 */
export function schemaResolver<T extends FieldValues = Record<string, unknown>>(
  schema: ZodTypeAny,
  prepare: (values: T) => unknown = (v) => v,
): Resolver<T> {
  return async (values, _context, options) => {
    const input = prepare(values);
    const parsed = await schema.safeParseAsync(input);
    if (parsed.success) return { values: parsed.data as T, errors: {} };
    const flat: Record<string, FieldError> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join(".");
      if (flat[path]) continue;
      flat[path] = { type: issue.code, message: zodIssueText(issue, input) };
    }
    return { values: {}, errors: toNestErrors(flat, options) };
  };
}

/**
 * The schema narrowed to the fields a form actually collects. A form that
 * fills only part of a record (a week grid, a settings drawer) is checked on
 * what it asks for; the rest is the service's to fill in or refuse.
 */
export function collectedPart(schema: ZodTypeAny, fields: Iterable<string>): ZodTypeAny {
  const shape = (schema as unknown as { shape?: Record<string, unknown> }).shape;
  const pick = (schema as unknown as { pick?: (m: Record<string, true>) => ZodTypeAny }).pick;
  if (!shape || !pick) return schema;
  const mask: Record<string, true> = {};
  for (const f of fields) if (f in shape) mask[f] = true;
  return pick.call(schema, mask);
}
