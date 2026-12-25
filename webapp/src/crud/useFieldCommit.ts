import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useToast } from "@/components/toastStore";
import { toApiError } from "@/lib/api/client";
import { camelToSnake } from "@/lib/casing";
import { useT } from "@/lib/i18n";
import { fieldLabel } from "./fieldLabels";
import { crudKeys, useResourcePatch } from "./hooks";
import { isBlank, listNames, requiredFieldsOf } from "./introspect";
import type { AnyResourceDescriptor } from "./types";
import { useUndoAction } from "./undoFeedback";
import { changeSetOf, useUndoJournal } from "./undoJournal";

/**
 * SAVING ONE CHANGE TO A RECORD'S FIELDS, wherever it is made: a list cell, the record page's in-place rows, the
 * phone's edit sheet. One behaviour for one act:
 *
 * 1. The new value shows at once. Every cached read of this record (the list pages, the record itself) is
 *    patched before the request leaves, so the cell that was edited already reads the new value.
 * 2. The fields are PATCHed, only the ones that changed.
 * 3. Saved: the change is journalled and a toast says what changed, with an Undo that puts it back
 *    (`undoJournal`, `useUndoAction`, the same as the record page always had).
 * 4. Refused: every cached read goes back to what it held, and the outcome carries the service's word per
 *    field (`toApiError().fieldErrors`), for the caller to show ON the field. Nothing is said in a toast unless
 *    the caller chooses to.
 */

/** What a commit came to. */
export type FieldCommitOutcome =
  | { ok: true; changed: boolean }
  | { ok: false; fieldErrors: Record<string, string>; message: string };

export interface FieldCommitInput {
  /** The record's id. */
  id: string;
  /** The record as the screen holds it: the "before" of every field written, for Undo. */
  row: Record<string, unknown> | null | undefined;
  /** snake_case field → its new value (already coerced to what the schema accepts). */
  changes: Record<string, unknown>;
}

/**
 * The cached data with the record `id` carrying `changes`. Walks what a list or record read keeps (a page
 * `{ data: [...] }`, a bare array, a record) a few levels down and returns new objects along the path it
 * changed, leaving every other reference as it was. Data with no such record comes back as it went in.
 */
export function patchCachedRecord<T>(data: T, id: string, changes: Record<string, unknown>): T {
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 4 || node == null || typeof node !== "object") return node;
    if (Array.isArray(node)) {
      let changed = false;
      const out = node.map((item) => {
        const next = walk(item, depth + 1);
        if (next !== item) changed = true;
        return next;
      });
      return changed ? out : node;
    }
    const rec = node as Record<string, unknown>;
    if (rec.id !== undefined && String(rec.id) === id) return { ...rec, ...changes };
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      const next = Array.isArray(v) || (v && typeof v === "object") ? walk(v, depth + 1) : v;
      if (next !== v) changed = true;
      out[k] = next;
    }
    return changed ? out : node;
  };
  return walk(data, 0) as T;
}

/** The service's word for each field, keyed by the snake_case field name the screens use. */
export function fieldErrorsByField(
  errors: Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(errors ?? {})) out[camelToSnake(k)] = v;
  return out;
}

/** "Price updated", "Price updated — Note cleared", "Note cleared". */
function useSaidOf(d: AnyResourceDescriptor) {
  const tr = useT();
  return useCallback(
    (changes: Record<string, unknown>) => {
      const written = Object.keys(changes).filter((k) => !isBlank(changes[k]));
      const cleared = Object.keys(changes).filter((k) => isBlank(changes[k]));
      const writtenNames = listNames(written.map((f) => fieldLabel(d, f)));
      const clearedNames = listNames(cleared.map((f) => fieldLabel(d, f)));
      if (!written.length) return tr("actions.inline.cleared", { fields: clearedNames });
      return cleared.length
        ? tr("actions.inline.updatedCleared", { fields: writtenNames, cleared: clearedNames })
        : tr("actions.inline.updated", { fields: writtenNames });
    },
    [d, tr],
  );
}

/**
 * Save a change to one record's fields with the shared behaviour (see the top of this file). The function it
 * returns resolves with the outcome and never rejects.
 */
export function useFieldCommit(d: AnyResourceDescriptor) {
  const qc = useQueryClient();
  const patch = useResourcePatch(d);
  const remember = useUndoJournal((s) => s.remember);
  const undo = useUndoAction(d);
  const toast = useToast();
  const tr = useT();
  const said = useSaidOf(d);
  const required = useMemo(() => requiredFieldsOf(d), [d]);
  const { mutateAsync } = patch;

  return useCallback(
    async ({ id, row, changes }: FieldCommitInput): Promise<FieldCommitOutcome> => {
      const before = row ?? {};
      const changeSet = changeSetOf(before, changes);
      if (Object.keys(changeSet).length === 0) return { ok: true, changed: false };
      // Only what moved is sent: a field typed in and put back is not a change.
      const body = Object.fromEntries(Object.keys(changeSet).map((f) => [f, changes[f]]));

      // Shown at once: every cached read of this record carries the new value before the request leaves.
      const queryKey: QueryKey = crudKeys(d.name).all;
      void qc.cancelQueries({ queryKey });
      const held = qc.getQueriesData({ queryKey });
      qc.setQueriesData({ queryKey }, (old: unknown) => patchCachedRecord(old, id, body));

      try {
        await mutateAsync({ id, body });
      } catch (e) {
        // Refused: every read goes back to what it held, and the reason goes to the field.
        for (const [key, data] of held) qc.setQueryData(key, data);
        const err = toApiError(e);
        return {
          ok: false,
          fieldErrors: fieldErrorsByField(err.fieldErrors),
          message: err.message || tr("actions.inline.failed"),
        };
      }

      // Journalled only once the write has landed: an edit the server refused never happened.
      const entry = remember({ resource: d.name, recordId: id, changes: changeSet }, { required });
      // A single act changed this value, so a single click has to be able to change it back.
      toast(
        said(body),
        entry
          ? {
              label: tr("actions.undo"),
              run: () => {
                void undo(entry);
              },
            }
          : undefined,
      );
      return { ok: true, changed: true };
    },
    [d, qc, mutateAsync, remember, required, toast, tr, said, undo],
  );
}
