import { t } from "@/lib/i18n/core";
import { batchCall, bulkFields, eachBody } from "./bulkActions";
import type { BulkAction, BulkOutcome, BulkScope } from "./types";
import { sendVerb, useVerbMutation } from "./verbCall";

type Row = Record<string, unknown>;

/** One bulk run: the move, the rows it reaches, how many were left out, what the person filled in. */
export interface BulkRunArgs {
  action: BulkAction<Row>;
  rows: readonly Row[];
  skipped: number;
  input: { reason?: string; values?: Record<string, unknown> };
  /** Told after each row of an `each` move, so a dialog can show how far it has got. */
  onProgress?: (done: number, of: number) => void;
}

/**
 * Runs a bulk move on the selected rows (`BulkAction`): one call per row in turn, a refusal of one row kept and
 * the others carried on, or one call for all of them. It resolves with how it went; only a `batch` call, which
 * stands or falls as one, rejects (with the service's words). The lists the move touches are made stale at the
 * end, and nothing is raised as a notice: the dialog that asked says the outcome in place.
 */
export function useBulkRun(d: Pick<BulkScope, "name" | "idField">) {
  const idField = d.idField ?? "id";
  return useVerbMutation<BulkRunArgs, BulkOutcome>({
    run: async ({ action, rows, skipped, input, onProgress }) => {
      if (action.batch) {
        await sendVerb(batchCall(action, rows, idField, input));
        return { done: rows.length, skipped, failed: [] };
      }
      // Something done once for all the rows (printing them, opening one document of them all, one call that
      // answers row by row): it stands or falls as one, as a batch call does, unless it names the rows it refused.
      if (action.all) {
        const failed = (await action.all(rows, input))?.failed ?? [];
        return { done: rows.length - failed.length, skipped, failed };
      }
      if (!action.each && !action.run) throw new Error("a bulk move needs each, run, batch or all");
      const fields = bulkFields(action);
      const outcome: BulkOutcome = { done: 0, skipped, failed: [] };
      for (const [i, row] of rows.entries()) {
        try {
          if (action.each) {
            await sendVerb({
              path: action.each.path(row),
              method: (action.each.method?.toLowerCase() ?? "post") as "post",
              body: eachBody(action.each, fields, row, input),
            });
          } else {
            await action.run?.(row, input);
          }
          outcome.done += 1;
        } catch (err) {
          outcome.failed.push({
            id: String(row[idField]),
            said: err instanceof Error && err.message ? err.message : t("actions.run.failed"),
          });
        }
        onProgress?.(i + 1, rows.length);
      }
      return outcome;
    },
    touches: ({ action }) => [d.name, ...(action.touches ?? [])],
    quiet: () => true,
  });
}
