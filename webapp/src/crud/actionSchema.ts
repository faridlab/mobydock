import type { ZodTypeAny } from "zod";
import type { VerbField } from "@/components/verb/VerbFields";
import { issueWords } from "@/lib/errorText";
import { deriveFields, humanize, valueWords } from "./introspect";
import type { RecordAction } from "./types";

/**
 * An action's input, described once as a Zod object.
 *
 * A record action that needs facts before it runs (a transfer reference, a reason, a date) can
 * list them as `fields`, or hand over the Zod object that already states them and let the form
 * and the check be derived from it: the same schema the service's request validation mirrors,
 * so what the form accepts and what the call accepts cannot drift.
 *
 * Deliberately the small vocabulary a verb form has (text, long text, a day or an instant, a
 * number, a choice, a yes/no). A field the schema marks as a reference to another record has no
 * picker here (a verb that needs one lists it in `fields` with its `resource`), so it reads as text.
 */
export function verbFieldsOf(schema: ZodTypeAny): VerbField[] {
  return deriveFields(schema).map((m): VerbField => {
    const base = {
      key: m.name,
      label: humanize(m.name),
      required: m.required,
      hint: m.description,
    };
    switch (m.kind) {
      case "number":
        return { ...base, kind: "number", decimal: m.decimal };
      case "boolean":
        return { ...base, kind: "check" };
      case "enum":
        return {
          ...base,
          kind: "select",
          options: (m.enumValues ?? []).map((v) => ({ value: v, label: valueWords(v) })),
        };
      case "date":
        return { ...base, kind: m.dateOnly === false ? "datetime" : "date" };
      case "text":
        return { ...base, kind: "textarea" };
      default:
        return { ...base, kind: "text" };
    }
  });
}

/**
 * The fields an action asks for: its own list (read off the record, when it is a function of it), else the ones
 * derived from its schema. A list read off the record needs the record: without one (a selection of many) there
 * is none, and one that cannot be read for this record asks nothing.
 */
export function actionFields<T>(a: RecordAction<T>, row?: T): readonly VerbField[] | undefined {
  if (typeof a.fields === "function") {
    if (row === undefined) return undefined;
    try {
      return a.fields(row);
    } catch {
      return undefined;
    }
  }
  if (a.fields) return a.fields;
  return a.schema ? verbFieldsOf(a.schema) : undefined;
}

/** What a verb form's values still lack, split by where it is said. */
export interface ValueProblems {
  /** Whether the call has to wait: the action's own check refused, or the schema did. */
  blocked: boolean;
  /** One sentence for the whole form: the action's own check, or a schema problem no shown field carries. */
  line?: string;
  /** The schema's first problem with each shown field, worded to sit under it. */
  fields: Record<string, string>;
}

/**
 * What is still wrong with the values: the action's own `check` answer first, then what its schema refuses, the
 * first problem per field. A problem with a field in `shown` is worded to sit under that field, so the dialog can
 * hold it back until the person has been at the field; a problem with any other field (or with the object as a
 * whole) joins `line`. `blocked` is true whenever anything is wrong, shown or not.
 */
export function valueProblems(
  own: string | undefined,
  schema: ZodTypeAny | undefined,
  values: Record<string, unknown>,
  shown: readonly string[] = [],
  labelOf: (key: string) => string = humanize,
): ValueProblems {
  const out: ValueProblems = { blocked: Boolean(own), line: own, fields: {} };
  if (!schema) return out;
  const given = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== "" && v != null));
  const parsed = schema.safeParse(given);
  if (parsed.success) return out;
  out.blocked = true;
  const seen = new Set<string>();
  for (const issue of parsed.error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : "";
    if (seen.has(key)) continue;
    seen.add(key);
    if (key && shown.includes(key)) out.fields[key] = issueWords(issue, given);
    else out.line ??= issueWords(issue, given, key ? labelOf(key) : undefined);
  }
  return out;
}

/**
 * What is still wrong with the values, in one sentence: the action's own `check` answer first, then the first
 * thing its schema refuses. Undefined when the call may go ahead.
 */
export function checkValues(
  own: string | undefined,
  schema: ZodTypeAny | undefined,
  values: Record<string, unknown>,
): string | undefined {
  return valueProblems(own, schema, values).line;
}

/**
 * What is still wrong with an action's values: its own `check` (which receives the record, for a rule that compares
 * the answer with what the record holds), then its schema. A `check` that throws says nothing rather than
 * blocking the run on a record it cannot read.
 */
export function actionCheck<T>(
  a: RecordAction<T>,
  values: Record<string, unknown>,
  row?: T,
): string | undefined {
  return actionProblems(a, values, row, false).line;
}

/**
 * `actionCheck`, with the schema's problems split onto the dialog's fields (see `valueProblems`); `onFields: false`
 * leaves them all in `line`.
 */
export function actionProblems<T>(
  a: RecordAction<T>,
  values: Record<string, unknown>,
  row?: T,
  onFields = true,
): ValueProblems {
  let own: string | undefined;
  try {
    own = a.check?.(values, row as T);
  } catch {
    own = undefined;
  }
  const fields = actionFields(a, row) ?? [];
  const labels = new Map(fields.map((f) => [f.key, f.label]));
  return valueProblems(
    own,
    a.schema,
    values,
    onFields ? fields.map((f) => f.key) : [],
    (key) => labels.get(key) ?? humanize(key),
  );
}

/** The line an action's `hint` says for what has been typed, or nothing (also when the hint cannot be worked out). */
export function actionHint<T>(
  a: RecordAction<T>,
  values: Record<string, unknown>,
  row: T,
): string | undefined {
  try {
    return a.hint?.(values, row) || undefined;
  } catch {
    return undefined;
  }
}

/** The values an action's form opens with: each field's `defaultValue`, then what `defaults` reads off the record. */
export function actionDefaults<T>(a: RecordAction<T>, row: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of actionFields(a, row) ?? []) {
    if (f.defaultValue !== undefined) out[f.key] = f.defaultValue;
  }
  try {
    Object.assign(out, a.defaults?.(row));
  } catch {
    // Defaults that cannot be read for this record leave the field empty.
  }
  return out;
}
