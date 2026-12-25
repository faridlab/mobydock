/**
 * Every validation error a person reads, worded in one place.
 *
 * An error reaches a screen from three directions: the generated schema
 * checking a form before it is sent, the service refusing a write with a list
 * of violations, and the service's deserializer refusing a body it could not
 * read. Each carries a stable code from one vocabulary — the service's
 * violation codes (`required`, `max_length`, `non_negative`, …) — and the
 * values the rule was checked against (`{ max: 80 }`). This file turns that
 * code and those values into the sentence shown, so the wording is the same
 * whichever layer caught the problem.
 *
 * TRANSLATING: the wording lives in the `errors` area of the dictionaries
 * (`@/lib/i18n/messages/<language>/errors.ts`); this file maps each code to its
 * key and the values it fills in. A code missing from the table falls back to
 * the message that arrived with it, so a new service rule still says something
 * sensible before it is given its own entry.
 */

import { defaultErrorMap, type ZodIssue } from "zod";
import { hasServerRuleText, serverRuleText } from "@/lib/api/serverSentences";
import { getLocale, type Locale, type MessageKey, t, translate } from "@/lib/i18n/core";

/** The language the table speaks in while `inLanguage` runs; otherwise the screen's. */
let speaking: Locale | undefined;
const tx = (key: MessageKey, vars?: Record<string, string>): string =>
  translate(speaking ?? getLocale(), key, vars);

/** `fn`, with the table worded in `locale` whatever language the screen is in. */
function inLanguage<T>(locale: Locale, fn: () => T): T {
  const before = speaking;
  speaking = locale;
  try {
    return fn();
  } finally {
    speaking = before;
  }
}

type Params = Readonly<Record<string, unknown>>;

/** A sentence for one code: `subject` is "This field" under the field, or the
 *  field's label when the error is shown away from it. Returning undefined
 *  means the values needed are missing, and the arriving message is used. */
type Text = (subject: string, p: Params) => string | undefined;

const num = (v: unknown): string | undefined =>
  typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? String(v) : undefined;

/** A bound at the largest integer a JS number holds exactly, either sign. */
const atSafeLimit = (v: unknown): boolean =>
  typeof v === "number" && Math.abs(v) === Number.MAX_SAFE_INTEGER;

/** `["a","b","c"]` → "a, b or c". */
function list(v: unknown): string | undefined {
  if (!Array.isArray(v) || v.length === 0) return undefined;
  const names = v.map(String);
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} ${tx("common.or")} ${names[names.length - 1]}`;
}

const when = <T>(v: T | undefined, f: (v: T) => string): string | undefined =>
  v === undefined ? undefined : f(v);

/** The sentence for a code's key, with the subject and values filled in. */
const say = (key: MessageKey, subject: string, vars: Record<string, string> = {}): string =>
  tx(key, { subject, ...vars });

/**
 * The vocabulary: the service's violation codes (write guard, field checks,
 * database constraints, deserializer), plus the few format codes the browser
 * checks on its own (`invalid_date`, `invalid_datetime`, `invalid_time`,
 * `not_integer`, `invalid_type`, `too_many_items`, `too_few_items`).
 */
const TEXTS: Record<string, Text> = {
  // Presence
  required: (s) => say("errors.required", s),
  not_blank: (s) => say("errors.notBlank", s),
  // Text length
  max_length: (s, p) => when(num(p.max), (n) => say("errors.maxLength", s, { n })),
  min_length: (s, p) => when(num(p.min), (n) => say("errors.minLength", s, { n })),
  length: (s, p) => when(num(p.length), (n) => say("errors.length", s, { n })),
  // Numbers
  max: (s, p) => when(num(p.max), (n) => say("errors.max", s, { n })),
  min: (s, p) => when(num(p.min), (n) => say("errors.min", s, { n })),
  range: (s, p) => {
    // A whole number's only bound is the largest one a browser holds exactly;
    // spelled out, sixteen digits say less than the plain fact.
    if (atSafeLimit(p.min) && atSafeLimit(p.max)) return say("errors.tooLarge", s);
    const lo = num(p.min);
    const hi = num(p.max);
    return lo !== undefined && hi !== undefined ? say("errors.range", s, { lo, hi }) : undefined;
  },
  positive: (s) => say("errors.positive", s),
  non_negative: (s) => say("errors.nonNegative", s),
  not_integer: (s) => say("errors.wholeNumber", s),
  integer: (s) => say("errors.wholeNumber", s),
  invalid_decimal: (s) => say("errors.decimal", s),
  // Form
  pattern: (s) => say("errors.pattern", s),
  invalid_pattern: (s) => say("errors.pattern", s),
  alpha_dash: (s) => say("errors.alphaDash", s),
  alpha_num: (s) => say("errors.alphaNum", s),
  email: (s) => say("errors.email", s),
  url: (s) => say("errors.url", s),
  invalid_uuid: (s) => say("errors.fromList", s),
  invalid_date: (s) => say("errors.date", s),
  invalid_datetime: (s) => say("errors.datetime", s),
  invalid_time: (s) => say("errors.time", s),
  invalid_ip: (s) => say("errors.ip", s),
  invalid: (s) => say("errors.invalid", s),
  values: (s, p) => {
    const options = list(p.values);
    if (!options) return undefined;
    return p.value !== undefined
      ? say("errors.notOneOf", s, { value: String(p.value), options })
      : say("errors.oneOf", s, { options });
  },
  invalid_type: (s, p) => {
    switch (p.expected) {
      case "number":
      case "float":
        return say("errors.number", s);
      case "integer":
        return say("errors.wholeNumber", s);
      case "boolean":
        return say("errors.boolean", s);
      case "date":
        return say("errors.date", s);
      case "string":
        return say("errors.text", s);
      default:
        return undefined;
    }
  },
  too_many_items: (s, p) => when(num(p.max), (n) => say("errors.tooManyItems", s, { n })),
  too_few_items: (s, p) => when(num(p.min), (n) => say("errors.tooFewItems", s, { n })),
  // Write rules
  unknown_field: (s) => say("errors.unknownField", s),
  // Requests the service could not read at all
  invalid_id: () => tx("errors.invalidId"),
  malformed_body: () => tx("errors.malformedBody"),
  // A list option the service refused: it names the parameter as it was sent.
  invalid_query: (_s, p) =>
    typeof p.parameter === "string" && p.parameter
      ? tx("errors.invalidQuery", { parameter: p.parameter })
      : undefined,
  field_not_writable: (s) => say("errors.notWritable", s),
  state_field_verbs_only: (s) => say("errors.notWritable", s),
  // References and uniqueness
  reference_missing: (s) => say("errors.referenceMissing", s),
  still_referenced: () => tx("errors.stillReferenced"),
  taken: (s) => say("errors.taken", s),
  unique: (s) => say("errors.taken", s),
  rule_broken: (s) => say("errors.ruleBroken", s),
  overlaps: () => tx("errors.overlaps"),
  // Names
  name_forbidden: () => tx("errors.nameForbidden"),
};

/**
 * A database rule names itself in the service's sentence ("is already taken
 * under the rule `account_code_taken`", "breaks the rule `unbalanced`", "overlaps
 * another one under the rule `overlapping_validity`"). The rule's name is an
 * identifier, never something to show, so the sentence is recognised and the
 * code it stands for read from it.
 */
function ruleKind(message: string): "taken" | "rule_broken" | "overlaps" | undefined {
  if (/already taken under the rule `[^`]*`/i.test(message)) return "taken";
  if (/overlaps another one under the rule `[^`]*`/i.test(message)) return "overlaps";
  if (/breaks the rule `[^`]*`/i.test(message)) return "rule_broken";
  return undefined;
}

/** A unique rule's code says so by its name (`account_code_taken`, `email_unique`). */
const looksUnique = (code: string): boolean => /(^|_)(taken|unique|duplicate)$/.test(code);

/**
 * The sentence for one error.
 *
 * `code` and `params` are the service's (or the schema check's); `fallback` is
 * the message that arrived with them, used when the code is unknown or its
 * values are missing; `fieldLabel` names the field when the error is shown away
 * from it ("Amount must not be negative" rather than "This field must…").
 */
/** Whether a code has its own wording here, rather than falling back to its message. */
export function hasErrorText(code: string): boolean {
  return Object.hasOwn(TEXTS, code) || hasServerRuleText(code);
}

export function errorText(
  code: string | undefined,
  params: Params | undefined,
  fallback: string,
  fieldLabel?: string,
): string {
  const subject = fieldLabel || tx("errors.thisField");
  const p = params ?? {};
  // A product's own words for a code win over the table's: it chose to say that rule itself.
  const known = serverRuleText(code, p) ?? (code ? TEXTS[code]?.(subject, p) : undefined);
  if (known) return known;
  const fromRule = ruleKind(fallback) ?? (code && looksUnique(code) ? "taken" : undefined);
  if (fromRule) return TEXTS[fromRule](fieldLabel || tx("errors.thisValue"), p) ?? fallback;
  return fallback;
}

/**
 * A whole message that may hold one or more database-rule sentences (the
 * service joins a refusal's violations with "; "), each replaced by its human
 * sentence. For a message that arrives without the violations beside it.
 */
export function withoutRuleNames(message: string): string {
  if (!/rule `/.test(message)) return message;
  return message
    .split(/;\s*/)
    .map((part) => errorText(undefined, undefined, part))
    .join("; ");
}

/** The value at an issue's path, to tell "missing" from "wrong". */
function valueAt(root: unknown, path: readonly (string | number)[]): unknown {
  let v: unknown = root;
  for (const k of path) {
    if (v == null || typeof v !== "object") return undefined;
    v = (v as Record<string | number, unknown>)[k];
  }
  return v;
}

/**
 * The code and values a Zod issue stands for, in the service's vocabulary.
 *
 * A generated check carries the service's code in `params.code` beside the
 * values it was checked against; a check Zod makes itself (`.max(80)`,
 * `.uuid()`, an enum) is mapped onto the same codes. Undefined for an issue
 * with no counterpart, which then keeps its own message.
 */
export function zodIssueCode(
  issue: ZodIssue,
  input?: unknown,
): { code: string; params: Params } | undefined {
  const i = issue as ZodIssue & Record<string, unknown>;
  if (issue.code === "custom") {
    const params = (i.params ?? {}) as Record<string, unknown>;
    return typeof params.code === "string" ? { code: params.code, params } : undefined;
  }
  switch (issue.code) {
    case "invalid_type": {
      const missing =
        i.received === "undefined" ||
        i.received === "null" ||
        (input !== undefined && valueAt(input, issue.path) == null);
      if (missing) return { code: "required", params: {} };
      return {
        code: i.expected === "integer" ? "not_integer" : "invalid_type",
        params: { expected: i.expected },
      };
    }
    case "too_big":
      if (i.type === "string") return { code: "max_length", params: { max: i.maximum } };
      if (i.type === "array" || i.type === "set")
        return { code: "too_many_items", params: { max: i.maximum } };
      if (i.type === "number" || i.type === "bigint")
        return i.inclusive === false
          ? { code: "range", params: {} }
          : { code: "max", params: { max: Number(i.maximum) } };
      return undefined;
    case "too_small":
      if (i.type === "string")
        return Number(i.minimum) === 1
          ? { code: "required", params: {} }
          : { code: "min_length", params: { min: i.minimum } };
      if (i.type === "array" || i.type === "set")
        return { code: "too_few_items", params: { min: i.minimum } };
      if (i.type === "number" || i.type === "bigint") {
        if (Number(i.minimum) === 0)
          return { code: i.inclusive === false ? "positive" : "non_negative", params: {} };
        return i.inclusive === false
          ? { code: "range", params: {} }
          : { code: "min", params: { min: Number(i.minimum) } };
      }
      return undefined;
    case "invalid_string": {
      const v = i.validation;
      if (v === "uuid") return { code: "invalid_uuid", params: {} };
      if (v === "email") return { code: "email", params: {} };
      if (v === "url") return { code: "url", params: {} };
      if (v === "datetime") return { code: "invalid_datetime", params: {} };
      if (v === "date") return { code: "invalid_date", params: {} };
      if (v === "time") return { code: "invalid_time", params: {} };
      if (v === "regex") return { code: "pattern", params: {} };
      return undefined;
    }
    case "invalid_enum_value":
      return { code: "values", params: { values: i.options } };
    case "not_multiple_of":
      return Number(i.multipleOf) === 1 ? { code: "not_integer", params: {} } : undefined;
    case "invalid_date":
      return { code: "invalid_date", params: {} };
    default:
      return undefined;
  }
}

/** The sentence for a Zod issue, worded by the same table as the service's
 *  violations. `input` is the value the schema was given. */
export function zodIssueText(issue: ZodIssue, input?: unknown, fieldLabel?: string): string {
  const mapped = zodIssueCode(issue, input);
  return errorText(mapped?.code, mapped?.params, issue.message, fieldLabel);
}

/**
 * The words for one thing a schema refused. A schema that said it in its own words (`.min(3, "…")`) keeps them;
 * one that left it to Zod's stock English, or whose message is only the table's own English sentence for the
 * rule (what the schema generator writes into its checks), is worded by the table above, in the language of the
 * screen. A blank required field reads as the short "Required" when `fieldLabel` is absent (the message sits
 * under the field, which names itself), and as "<label> is required" when it is shown away from it.
 */
export function issueWords(issue: ZodIssue, input?: unknown, fieldLabel?: string): string {
  const stock = defaultErrorMap(issue, { defaultError: issue.message, data: input }).message;
  const standard = inLanguage("en", () => [
    zodIssueText(issue, input),
    zodIssueText(issue, input, fieldLabel),
  ]);
  if (issue.message !== stock && !standard.includes(issue.message)) return issue.message;
  if (!fieldLabel && zodIssueCode(issue, input)?.code === "required")
    return t("errors.requiredShort");
  return zodIssueText(issue, input, fieldLabel);
}
