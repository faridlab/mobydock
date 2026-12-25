import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { t } from "@/lib/i18n/core";
import { crudKeys, useResourcePatch } from "./hooks";
import { isBlank, requiredFieldsOf } from "./introspect";
import type { AnyResourceDescriptor } from "./types";
import { isLive, planRevert, type UndoEntry, useUndoJournal } from "./undoJournal";

/**
 * Putting one journalled edit back.
 *
 * The record is re-read from the server first, never from the cache: what makes a
 * revert safe or unsafe is what the record says RIGHT NOW, and a cached copy is
 * exactly the thing that might be out of date. Only then is the previous value
 * written, through the same PATCH any other edit uses — a revert is an ordinary
 * write with an unusual reason, and it is recorded as such in the record's own
 * audit trail.
 */

export type RevertOutcome =
  | { ok: true; fields: string[] }
  /** Someone wrote to these fields after this edit — putting the old value back
   *  would erase their newer decision, so nothing was written. */
  | { ok: false; reason: "moved"; fields: string[]; by?: string; at?: string }
  /** Older than the window the journal trusts. Dropped rather than applied. */
  | { ok: false; reason: "expired" }
  /** The value to put back is no value at all, for a field the record cannot be
   *  saved without — the field was empty before this edit filled it. There is no
   *  writable "before" to go back to. */
  | { ok: false; reason: "required"; fields: string[] }
  /** The record could not be read — deleted, or unreachable. */
  | { ok: false; reason: "unreadable"; message: string };

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const asText = (v: unknown): string | undefined =>
  typeof v === "string" && v !== "" ? v : undefined;

export function useRevert(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  const patch = useResourcePatch(d);
  const forget = useUndoJournal((s) => s.forget);

  const requiredFields = useMemo(() => requiredFieldsOf(d), [d]);

  return useCallback(
    async (entry: UndoEntry): Promise<RevertOutcome> => {
      if (!isLive(entry, Date.now())) {
        forget(entry.id);
        return { ok: false, reason: "expired" };
      }

      let current: Record<string, unknown>;
      try {
        // `staleTime: 0` so this is a real read, not the copy on screen.
        current = asRecord(
          await qc.fetchQuery({
            queryKey: crudKeys(d.name).detail(entry.recordId),
            queryFn: () => d.repository().findById(entry.recordId),
            staleTime: 0,
          }),
        );
      } catch (err) {
        return {
          ok: false,
          reason: "unreadable",
          message: (err as Error).message || t("actions.undo.unreadable"),
        };
      }

      const plan = planRevert(entry, current);

      // Putting nothing back into a field the record requires is the same illegal
      // write the cascade is careful not to make. The journal declines to hold such
      // an edit in the first place (`isRevertible`), so reaching this means an entry
      // written before that rule existed — it can never apply, so it is dropped.
      const unwritable = Object.entries(plan.restore)
        .filter(([field, value]) => isBlank(value) && requiredFields.has(field))
        .map(([field]) => field);
      if (unwritable.length) {
        forget(entry.id);
        return { ok: false, reason: "required", fields: unwritable };
      }

      if (plan.moved.length) {
        // Who to name in the refusal. The record only remembers its LAST writer,
        // so this is who to ask about rather than provably the author of the
        // change that blocked us — worth naming anyway, and worth not overstating.
        const meta = asRecord(current.metadata);
        return {
          ok: false,
          reason: "moved",
          fields: plan.moved,
          by: asText(meta.updated_by),
          at: asText(meta.updated_at),
        };
      }

      await patch.mutateAsync({ id: entry.recordId, body: plan.restore });
      forget(entry.id);
      return { ok: true, fields: Object.keys(plan.restore) };
    },
    [qc, d, patch, forget, requiredFields],
  );
}
