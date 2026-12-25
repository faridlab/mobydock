import { bodyOf, type VerbField } from "@/components/verb/VerbFields";
import { t } from "@/lib/i18n/core";
import { actionFields, type ValueProblems, valueProblems } from "./actionSchema";
import { humanize } from "./introspect";
import { lifecycleStateOf, permitted } from "./recordActions";
import type {
  AnyResourceDescriptor,
  BulkAction,
  BulkOutcome,
  BulkScope,
  RecordAction,
  RecordVerb,
} from "./types";

type Row = Record<string, unknown>;

/**
 * Whether a bulk move applies to one selected row, by the state it is in and the rule the move states: the same
 * reading a record's own action gets (`recordActions.ts`), without the "opens later" distinction, since a row
 * a move does not reach is simply skipped.
 */
export function appliesTo(
  d: Pick<BulkScope, "lifecycle">,
  action: Pick<BulkAction, "from" | "when">,
  row: Row,
): boolean {
  if (action.from) {
    const state = lifecycleStateOf(d, row);
    if (state === undefined || !action.from.includes(state)) return false;
  }
  if (action.when) {
    try {
      return action.when(row);
    } catch {
      // A rule that cannot be read for this row reaches nothing, rather than a row it may not suit.
      return false;
    }
  }
  return true;
}

/** A record action that opted into the selection bar, as the bulk move it stands for: its verb, run once per row. */
function fromRecordAction(a: RecordAction<Row>): BulkAction<Row> | null {
  if (!a.verb && !a.run) return null;
  return {
    id: a.id,
    label: a.label,
    role: a.role,
    from: a.from,
    when: a.when,
    permission: a.permission,
    each: a.verb,
    run: a.run,
    confirm: a.confirm
      ? (rows) => (typeof a.confirm === "function" ? a.confirm(rows[0]) : a.confirm)
      : undefined,
    reason: a.reason,
    reasons: a.reasons,
    fields: typeof a.fields === "function" ? undefined : a.fields,
    schema: a.schema,
    check: a.check ? (values, rows) => a.check?.(values, rows[0] ?? {}) : undefined,
    touches: a.touches,
    done: typeof a.done === "string" ? a.done : undefined,
  };
}

/**
 * The moves the selection bar offers beyond the generic edit and delete: the resource's `bulkActions`, then each of
 * its `actions` that opted in with `bulk: true` (run once for every selected row it applies to). A danger move
 * is never a bar's lead; the bar draws it after the others.
 */
export function bulkActionsOf(d: AnyResourceDescriptor): BulkAction<Row>[] {
  const own = ((d.bulkActions ?? []) as BulkAction<Row>[]).filter(permitted);
  const taken = new Set(own.map((a) => a.id));
  const fromActions = ((d.actions ?? []) as RecordAction<Row>[])
    // A form read off the record has no one record to read in a selection, as a phrase has none to type.
    .filter(
      (a) =>
        a.bulk &&
        !a.confirmPhrase &&
        typeof a.fields !== "function" &&
        !taken.has(a.id) &&
        permitted(a),
    )
    .map(fromRecordAction)
    .filter((a): a is BulkAction<Row> => a !== null);
  return [...own, ...fromActions];
}

/** The selected rows a move reaches, and how many it leaves out. */
export function splitRows(
  d: Pick<BulkScope, "lifecycle">,
  action: BulkAction<Row>,
  rows: readonly Row[],
): { apply: Row[]; skipped: number } {
  const apply = rows.filter((r) => appliesTo(d, action, r));
  return { apply, skipped: rows.length - apply.length };
}

/** The fields a bulk move asks for: its own list, else the ones derived from its schema. */
export function bulkFields(a: BulkAction<Row>): readonly VerbField[] | undefined {
  return actionFields(a as unknown as RecordAction<Row>);
}

/** The body one `each` call carries for a row: the verb's own `body`, else the fields' values with blanks dropped. */
export function eachBody(
  verb: RecordVerb<Row> | undefined,
  fields: readonly VerbField[] | undefined,
  row: Row,
  input: { reason?: string; values?: Record<string, unknown> },
): Record<string, unknown> | undefined {
  if (verb?.body) return verb.body(row, input) as Record<string, unknown> | undefined;
  if (fields) return bodyOf([...fields], input.values ?? {});
  return undefined;
}

/**
 * The one call a `batch` move makes. The default body is the ids of the rows it reaches, with the fields' values
 * and the reason beside them.
 */
export function batchCall(
  action: BulkAction<Row>,
  rows: readonly Row[],
  idField: string,
  input: { reason?: string; values?: Record<string, unknown> },
): { path: string; method: "post" | "put" | "patch" | "delete"; body: Record<string, unknown> } {
  const batch = action.batch;
  if (!batch) throw new Error("batchCall needs a batch move");
  const fields = bulkFields(action);
  const body =
    (batch.body?.(rows, input) as Record<string, unknown> | undefined) ??
    ({
      ids: rows.map((r) => String(r[idField])),
      ...(fields ? bodyOf([...fields], input.values ?? {}) : {}),
      ...(input.reason ? { reason: input.reason } : {}),
    } as Record<string, unknown>);
  return {
    path: typeof batch.path === "function" ? batch.path(rows) : batch.path,
    method: (batch.method?.toLowerCase() ?? "post") as "post" | "put" | "patch" | "delete",
    body,
  };
}

/** What was done, in a sentence: the move's own `done`, else the counts. */
export function outcomeSaid(action: BulkAction<Row>, outcome: BulkOutcome): string {
  const own = typeof action.done === "function" ? action.done(outcome) : action.done;
  if (own) return own;
  const parts = [t("actions.bulk.done", { count: outcome.done })];
  if (outcome.failed.length) parts.push(t("actions.bulk.failed", { count: outcome.failed.length }));
  if (outcome.skipped) parts.push(t("actions.bulk.skipped", { count: outcome.skipped }));
  return parts.join(" ");
}

/** What is still wrong with the values a bulk move was given: its own `check`, then its schema. */
export function bulkCheck(
  a: BulkAction<Row>,
  values: Record<string, unknown>,
  rows: readonly Row[],
): string | undefined {
  return bulkProblems(a, values, rows, false).line;
}

/** `bulkCheck`, with the schema's problems split onto the dialog's fields (see `valueProblems`). */
export function bulkProblems(
  a: BulkAction<Row>,
  values: Record<string, unknown>,
  rows: readonly Row[],
  onFields = true,
): ValueProblems {
  let own: string | undefined;
  try {
    own = a.check?.(values, rows);
  } catch {
    own = undefined;
  }
  const fields = bulkFields(a) ?? [];
  const labels = new Map(fields.map((f) => [f.key, f.label]));
  return valueProblems(
    own,
    a.schema,
    values,
    onFields ? fields.map((f) => f.key) : [],
    (key) => labels.get(key) ?? humanize(key),
  );
}

/** The line a bulk move's `hint` says for what has been typed, or nothing. */
export function bulkHint(
  a: BulkAction<Row>,
  values: Record<string, unknown>,
  rows: readonly Row[],
): string | undefined {
  try {
    return a.hint?.(values, rows) || undefined;
  } catch {
    return undefined;
  }
}

/** The values a bulk move's form opens with: each field's `defaultValue`, then what `defaults` reads off the rows. */
export function bulkDefaults(a: BulkAction<Row>, rows: readonly Row[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of bulkFields(a) ?? []) {
    if (f.defaultValue !== undefined) out[f.key] = f.defaultValue;
  }
  try {
    Object.assign(out, a.defaults?.(rows));
  } catch {
    // Defaults that cannot be read for these rows leave the fields empty.
  }
  return out;
}

/** What a bulk move says before it runs, for the rows it reaches. */
export function bulkConfirm(a: BulkAction<Row>, rows: readonly Row[]): string | undefined {
  if (typeof a.confirm !== "function") return a.confirm;
  try {
    return a.confirm(rows);
  } catch {
    return undefined;
  }
}
