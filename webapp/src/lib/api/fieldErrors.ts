/**
 * Field errors read out of a refusal the service words as one sentence.
 *
 * The service answers a body it cannot read with the deserializer's own words,
 * as plain text: "Failed to deserialize the JSON body into the target type:
 * missing field `name` at line 1 column 2", or with the path to the value in
 * front, "status: unknown variant `open`, expected one of `draft`, `pending`".
 * It sends no list of fields beside it, so the field is in the sentence or
 * nowhere. This reads it from there, for the two shapes a form can act on, and
 * says it the way the form says its own errors. Anything else is left as the
 * sentence it arrived as.
 */

import { camelToSnake } from "@/lib/casing";
import { errorText, hasErrorText } from "@/lib/errorText";
import { t } from "@/lib/i18n/core";
import { midSentence } from "@/lib/words";

const PREFIX = /^failed to deserialize the json body into the target type:\s*/i;
const TAIL = /\s+at line \d+ column \d+\s*$/i;

/** `employeeId` or `lines[0].unit_price` → the form's snake-case field name. */
function fieldOf(path: string): string {
  return camelToSnake(path.split(/[.[]/)[0] ?? path);
}

/** The deserializer names Rust types; the error table names what to type. */
function expectedOf(t: string): string | undefined {
  if (/^[iu](8|16|32|64|128|size)$/.test(t)) return "integer";
  if (/^f(32|64)$/.test(t)) return "number";
  if (t === "a boolean" || t === "bool") return "boolean";
  return undefined;
}

/** Backticked options list → its names. */
function options(list: string): string[] {
  return [...list.matchAll(/`([^`]*)`/g)].map((m) => m[1]);
}

export function fieldErrorsFromMessage(message: string): Record<string, string> | undefined {
  if (!PREFIX.test(message)) return undefined;
  const rest = message.replace(PREFIX, "").replace(TAIL, "");

  const missing = rest.match(/(?:^|:\s*)missing field `([^`]+)`/);
  if (missing)
    return {
      [fieldOf(missing[1])]: errorText(
        "required",
        {},
        t("errors.required", { subject: t("errors.thisField") }),
      ),
    };

  const at = rest.match(/^([\w.[\]]+):\s*(.*)$/);
  if (!at) return undefined;
  const [, path, what] = at;
  const variant = what.match(/^unknown variant `([^`]*)`, expected (?:one of )?(.*)$/);
  if (variant) {
    const params = { value: variant[1], values: options(variant[2]) };
    return { [fieldOf(path)]: errorText("values", params, what) };
  }
  const type = what.match(/^invalid type: .*?, expected (.*)$/);
  if (type) {
    const expected = expectedOf(type[1]);
    return {
      [fieldOf(path)]: errorText(
        "invalid_type",
        { expected },
        t("errors.expected", { type: type[1] }),
      ),
    };
  }
  return undefined;
}

/** One rule a write broke, as the service's 422 lists it. */
export interface Violation {
  /** The field, in the casing the entity serializes; `lines/3/amount` for a child row, empty for the whole record. */
  path: string;
  code: string;
  params?: Record<string, unknown>;
  message: string;
}

/** `lines/3/amount` → the form's `lines.3.amount`. */
function formPath(path: string): string {
  return path.split("/").filter(Boolean).join(".");
}

/** "name must be at most 80 characters" said under the `name` field reads "This field must…". */
function underTheField(path: string, message: string): string {
  const leaf = path.split("/").pop() ?? path;
  for (const head of [`\`${leaf}\` `, `${leaf} `]) {
    if (message.startsWith(head)) return `This field ${message.slice(head.length)}`;
  }
  return message;
}

/** One violation in the words of the error table (`@/lib/errorText`), from its
 *  code and values; the service's own sentence when the code is not in it. */
export function violationText(v: Violation, fieldLabel?: string): string {
  return errorText(v.code, v.params, underTheField(v.path, v.message), fieldLabel);
}

/** The whole-record violations that came with a set of field errors, by the
 *  field-error object they came with. Kept beside it rather than inside it, so
 *  every reader of the field errors still finds only fields there. */
const recordNotes = new WeakMap<object, readonly string[]>();

/**
 * The whole-record rules a refusal broke ("the entries do not balance"), worded,
 * for the field errors `fieldErrorsFromViolations` returned with them. Empty
 * when there were none, or when the errors came from elsewhere. A refusal of
 * ONLY whole-record rules returns no field errors at all, and its message says
 * them.
 */
export function recordErrorsOf(errors: Record<string, string> | undefined): readonly string[] {
  return (errors && recordNotes.get(errors)) || [];
}

/** The fields a refused write names, each with the first rule it broke there. A
 *  violation of the whole record names no field: it is kept for `recordErrorsOf`,
 *  and stays in the message. */
export function fieldErrorsFromViolations(
  violations: readonly Violation[] | undefined,
): Record<string, string> | undefined {
  const errors: Record<string, string> = {};
  const notes: string[] = [];
  for (const v of violations ?? []) {
    const field = formPath(v.path);
    if (!field) notes.push(violationText(v));
    else if (!(field in errors)) errors[field] = violationText(v);
  }
  if (!Object.keys(errors).length) return undefined;
  if (notes.length) recordNotes.set(errors, notes);
  return errors;
}

/**
 * The fields whose violation has words of its own here (the error table's, or a product's: `setServerRuleTexts`),
 * worded. For a refusal that lists a sentence per field beside its violations (`errors`): the sentence stays for
 * every field, and these replace it where the code is known. A violation of the whole record names no field and
 * is left to `fieldErrorsFromViolations`.
 */
export function codedFieldErrors(
  violations: readonly Violation[] | undefined,
): Record<string, string> | undefined {
  const errors: Record<string, string> = {};
  for (const v of violations ?? []) {
    const field = formPath(v.path);
    if (field && hasErrorText(v.code) && !(field in errors)) errors[field] = violationText(v);
  }
  return Object.keys(errors).length ? errors : undefined;
}

/**
 * The refusal in a sentence a person can act on, for the toast beside it. A field is named by the word the
 * form shows for it (`labelOf`, from the resource's field labels); one the caller has no word for is read off
 * its name.
 */
export function describeFieldErrors(
  errors: Record<string, string>,
  labelOf?: (field: string) => string | undefined,
): string {
  const names = Object.keys(errors).map((f) => {
    const given = labelOf?.(f);
    return given ? midSentence(given) : f.replace(/_id$/, "").replace(/_/g, " ");
  });
  return t("errors.fieldsRefused", { names: names.join(", "), count: names.length });
}
