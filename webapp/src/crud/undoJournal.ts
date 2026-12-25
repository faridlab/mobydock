import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useActingOrg } from "@/auth/actingOrg";
import { tokenStore } from "@/auth/tokenStore";
import { isPersistable } from "@/lib/query/persister";
import { isBlank } from "./introspect";

/**
 * A short-lived record of what each write changed, so a wrong edit can be put
 * back.
 *
 * WHY IT LIVES IN THE BROWSER. Nothing on the server keeps a field's previous
 * value: `metadata` records WHO last wrote and WHEN, and `AuditLog` records
 * security events, but neither keeps what the field said before. The only party
 * that knows the old value is the screen that replaced it — so that is where the
 * journal is, and the honest limits follow from it: it can undo YOUR edits in
 * THIS browser, and it cannot undo a colleague's mistake, the same mistake made
 * on another device, or anything at all once site data is cleared. A revision
 * table written by the service is the only thing that lifts those limits.
 *
 * WHY ONE HOUR. The journal holds a value that WAS true. The longer it is held,
 * the likelier someone has since made a deliberate decision about that field, and
 * "put it back" stops meaning "undo my mistake" and starts meaning "discard their
 * work". An hour is short enough that the remembered value is still the recent
 * past. It is a bound on staleness, not a guarantee of safety — `planRevert` is
 * what actually checks, every single time, that the value has not moved.
 *
 * WHOSE IT IS. The journal sits in localStorage, so it outlives the session that
 * wrote it, and each entry holds field values as the writer saw them. Every
 * entry is stamped with the signed-in person and the acting company and is only
 * read back under the same pair; the journal is also emptied when a session ends
 * or the company changes. A resource a product keeps off the device (the
 * denylist, or not on its allowlist: `isPersistable`) — the same rule as the persisted query cache — is never
 * journalled at all.
 */

/** How long an entry can be reverted before it is dropped as too old to trust. */
export const UNDO_WINDOW_MS = 60 * 60 * 1000;

/** How many entries the journal keeps at most, oldest dropped first. Bounds what
 *  a long editing session can put in browser storage. */
const MAX_ENTRIES = 200;

/** What one field was, and what the edit made it. */
export interface UndoChange {
  before: unknown;
  after: unknown;
}

/** One write, as the screen that made it saw it. */
export interface UndoEntry {
  /** journal-local id, not the record's. */
  id: string;
  /** resource key in the registry (`descriptor.name`), used to reach its repository. */
  resource: string;
  /** the record that was written. */
  recordId: string;
  /** field → before/after. A cascade writes several at once and they undo together. */
  changes: Record<string, UndoChange>;
  /** epoch ms of the write. */
  at: number;
  /** who wrote it, for which company (`journalOwner`); read back only under the same. */
  owner: string;
}

/** The signed-in person and the acting company an entry belongs to. */
export function journalOwner(): string {
  return `${tokenStore.getCachedUser()?.id ?? ""}@${useActingOrg.getState().orgId}`;
}

/**
 * Whether two field values mean the same thing.
 *
 * Compared loosely on purpose: a value makes a round trip through the API between
 * being written and being read back, and comes home as the same fact in a
 * different shape — `null` for a cleared field the form set to `""`, `1200.00`
 * for the `1200` that was sent. A false MATCH would let a revert overwrite
 * someone's newer value, so the looseness is confined to cases where the two
 * really are one value: empty-ish, or numerically equal.
 *
 * The reverse mistake — reading one value as two, e.g. a timestamp the server
 * re-formatted — costs a revert that refuses and explains itself. That is the
 * direction this is allowed to fail in.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  if (typeof a === "object" || typeof b === "object")
    return JSON.stringify(a) === JSON.stringify(b);
  const numeric =
    (typeof a === "number" || typeof a === "string") &&
    (typeof b === "number" || typeof b === "string");
  if (numeric) {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  }
  return String(a) === String(b);
}

/** An entry is revertible only inside the window it was written in. */
export function isLive(entry: UndoEntry, now: number): boolean {
  return now - entry.at < UNDO_WINDOW_MS;
}

export interface RevertPlan {
  /** The patch that puts the record back — field → its previous value. */
  restore: Record<string, unknown>;
  /** Fields that no longer hold what this edit set, i.e. someone wrote after us. */
  moved: string[];
}

/**
 * What reverting this entry would do, given the record as the server has it NOW.
 *
 * `moved` is the whole safety story. A field that no longer holds what this edit
 * set has been decided again since — by a colleague, or by this same person in a
 * later edit — and writing the old value back would erase that newer decision
 * rather than the mistake. The caller refuses the entry when anything moved: an
 * edit is one act, and putting half of it back is how you get the record that
 * neither person intended (a country restored under a city chosen for a different
 * one).
 */
export function planRevert(entry: UndoEntry, current: Record<string, unknown>): RevertPlan {
  const restore: Record<string, unknown> = {};
  const moved: string[] = [];
  for (const [field, change] of Object.entries(entry.changes)) {
    if (!sameValue(current[field], change.after)) moved.push(field);
    restore[field] = change.before;
  }
  return { restore, moved };
}

/**
 * The journal-worthy part of a write: the fields whose value actually moved.
 *
 * A form submits what its dirty fields hold, which is not the same as what
 * changed — a field can be typed in and put back. Recording those would offer an
 * undo that does nothing, so they are dropped here and an edit that changed
 * nothing produces no entry at all.
 */
export function changeSetOf(
  before: Record<string, unknown> | null | undefined,
  written: Record<string, unknown>,
): Record<string, UndoChange> {
  const out: Record<string, UndoChange> = {};
  for (const [field, after] of Object.entries(written)) {
    const was = before?.[field];
    if (sameValue(was, after)) continue;
    out[field] = { before: was ?? null, after };
  }
  return out;
}

/**
 * Whether this edit's previous state is one the record could be saved in.
 *
 * A field that was empty and cannot be empty has no writable "before": putting it
 * back would mean sending the null the schema forbids. Such an edit is not
 * undoable at all — it happens when a record was already missing a value that it
 * requires — so the journal declines to hold it rather than offering a way back
 * that could only ever fail.
 *
 * All or nothing, like a revert: one edit's fields go back together or not at all.
 */
export function isRevertible(
  changes: Record<string, UndoChange>,
  required?: ReadonlySet<string>,
): boolean {
  if (!required?.size) return true;
  return !Object.entries(changes).some(([f, c]) => required.has(f) && isBlank(c.before));
}

interface JournalState {
  entries: UndoEntry[];
  /** Record a write. Returns the stored entry, or undefined when there is nothing
   *  to undo — the write changed nothing, or its previous state is one the record
   *  cannot be saved in (`required`, from `requiredFieldsOf`). */
  remember: (
    write: Omit<UndoEntry, "id" | "at" | "owner">,
    opts?: { required?: ReadonlySet<string>; now?: number },
  ) => UndoEntry | undefined;
  /** Drop one entry — after it is reverted, or once it is too old to apply. */
  forget: (id: string) => void;
  /** Drop everything outside the window. */
  prune: (now?: number) => void;
  /** Drop everything — the session ended or the acting company changed. */
  clear: () => void;
}

let seq = 0;

export const useUndoJournal = create<JournalState>()(
  persist(
    (set) => ({
      entries: [],

      remember: (write, opts) => {
        const now = opts?.now ?? Date.now();
        if (Object.keys(write.changes).length === 0) return undefined;
        if (!isPersistable(write.resource)) return undefined;
        if (!isRevertible(write.changes, opts?.required)) return undefined;
        const entry: UndoEntry = {
          ...write,
          id: `${now}-${++seq}`,
          at: now,
          owner: journalOwner(),
        };
        set((s) => ({
          // Pruned on every write rather than on a timer: the journal is only ever
          // read right after it is written to, so there is no state to keep warm.
          entries: [entry, ...s.entries.filter((e) => isLive(e, now))].slice(0, MAX_ENTRIES),
        }));
        return entry;
      },

      forget: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),

      prune: (now = Date.now()) =>
        set((s) => ({ entries: s.entries.filter((e) => isLive(e, now)) })),

      clear: () => set({ entries: [] }),
    }),
    {
      // Survives the reload, which is the point: a reload is what a person does
      // right after realising they changed the wrong field.
      name: "bb-undo-journal",
      // Entries written before they carried an owner belong to no one that can
      // be checked, so they are dropped rather than shown to whoever is here.
      version: 2,
      migrate: () => ({ entries: [] }),
      partialize: (s) => ({ entries: s.entries }),
    },
  ),
);

/** A stable empty list, so a record with no history doesn't hand React a fresh
 *  array on every read and re-render forever (see the note in `src/staff/store.ts`). */
const NO_ENTRIES: UndoEntry[] = [];

export { NO_ENTRIES };

/** Every live entry for one record that the current person wrote for the
 *  current company, newest first. */
export function livingEntriesFor(
  entries: UndoEntry[],
  resource: string,
  recordId: string,
  now: number,
  owner: string = journalOwner(),
): UndoEntry[] {
  const mine = entries.filter(
    (e) =>
      e.resource === resource && e.recordId === recordId && e.owner === owner && isLive(e, now),
  );
  return mine.length ? mine.sort((a, b) => b.at - a.at) : NO_ENTRIES;
}
