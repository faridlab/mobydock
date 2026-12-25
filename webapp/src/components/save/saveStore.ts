/**
 * The dirty registry behind a page that saves through one bar.
 *
 * Every part of a page that holds edits (a card's form, a list of rows, a toggle) registers here as a section:
 * whether it has unsaved changes, how many, how to save them and how to put them back. The page's one save bar
 * reads the sum, Save runs the dirty sections' saves one after another in their declared order, and Discard
 * puts every section back. A section whose save fails keeps its changes and carries the error; the ones that
 * saved stay saved, so saving again only runs what is still unsaved.
 *
 * Sections can also say how complete they are (required fields missing, optional and empty), which a section
 * index shows beside a long editor. Plain TypeScript, no React: `SaveScope` holds one store per page.
 */

import { getErrorMessage } from "@/lib/api/client";
import { t } from "@/lib/i18n/core";

/** How complete a section is, for the section index. */
export interface SectionCompleteness {
  /** Required values still missing: the index shows an amber dot with this count. */
  missing?: number;
  /** Nothing filled in, and nothing required: the index shows a hollow dot. */
  empty?: boolean;
}

/** What a section says about itself, every time it changes. */
export interface SectionReport {
  /** The heading it shows under (a `SettingsSection` or an anchor); the section's own id when absent. */
  group?: string;
  /** The section's name in words, for an error and the index. */
  label?: string;
  isDirty: boolean;
  /** How many changes it holds; one when dirty and not given. */
  changeCount?: number;
  /** Its place in the save order; sections without one save after those with one, in the order they mounted. */
  order?: number;
  completeness?: SectionCompleteness;
}

export interface SectionHandlers {
  /** Persist the section's changes. Throw (or reject) to say it failed; the message is shown on the section. */
  save?: () => Promise<void> | void;
  /** Put the section's values back to what was last saved. */
  reset?: () => void;
}

/** One section as the bar and the index read it. */
export interface SectionView {
  id: string;
  group: string;
  label?: string;
  /** Dirty and not just saved: what Save will run. */
  dirty: boolean;
  changeCount: number;
  order?: number;
  completeness?: SectionCompleteness;
  /** Why its last save failed, in words; null once it saved or was put back. */
  error: string | null;
  /**
   * The last save failed because the section's own checks refused its values (a field to fix), not because the
   * service or the network did: nothing is wrong with trying again, the person has something to correct first.
   */
  invalid: boolean;
  /** Its save is running now. */
  saving: boolean;
}

/** A heading the index can scroll to: a settings section, or a card a long editor marked. */
export interface AnchorView {
  id: string;
  label: string;
  element: HTMLElement | null;
}

/** The index's mark for a heading. `neutral`: no saver in it says how complete it is, so it claims nothing. */
export type IndexState = "done" | "missing" | "empty" | "error" | "neutral";

export interface IndexItem extends AnchorView {
  state: IndexState;
  /** The required values missing, for the amber dot's count. */
  missing: number;
}

export interface ScopeState {
  /** Every registered section, in save order. */
  sections: readonly SectionView[];
  /** Any section holds unsaved changes. */
  dirty: boolean;
  /** The changes held, summed over the dirty sections. */
  changeCount: number;
  /** A save is running; the bar's buttons wait for it. */
  saving: boolean;
  /** The sections whose last save failed. */
  failed: readonly SectionView[];
  /** The headings, in the order they stand on the page, with their marks. */
  index: readonly IndexItem[];
}

export interface SaveOutcome {
  /** Every section that was asked to save did. */
  ok: boolean;
  saved: string[];
  failed: string[];
  /** Not run, because an earlier section failed and the scope stops on an error. */
  skipped: string[];
}

export interface SaveStoreOptions {
  /** Stop at the first failed section and leave the later ones unsaved, for saves that depend on each other. */
  stopOnError?: boolean;
}

/** Thrown by a section whose own checks refused its values (a form with an invalid field). */
export class SectionInvalidError extends Error {
  constructor(message = t("shared.save.invalid")) {
    super(message);
    this.name = "SectionInvalidError";
  }
}

interface Entry {
  id: string;
  seq: number;
  report: SectionReport;
  handlers: { current: SectionHandlers };
  error: string | null;
  invalid: boolean;
  saving: boolean;
  /** Saved in the last run and not heard from since: not dirty, whatever it last said. */
  justSaved: boolean;
}

interface Anchor {
  id: string;
  label: string;
  element: HTMLElement | null;
}

export interface SaveStore {
  /** Add a section. Returns the function that removes it. */
  register(id: string, handlers: { current: SectionHandlers }): () => void;
  /** Say what a registered section holds now. */
  report(id: string, report: SectionReport): void;
  /** Add a heading for the index. Returns the function that removes it. */
  anchor(id: string, label: string, element: HTMLElement | null): () => void;
  getState(): ScopeState;
  subscribe(listener: () => void): () => void;
  /** Save every dirty section in order. While a save runs, a second call joins it instead of starting another. */
  save(): Promise<SaveOutcome>;
  /** Put every changed or failed section back. Ignored while a save runs. */
  discard(): void;
  setOptions(options: SaveStoreOptions): void;
}

const EMPTY_OUTCOME: SaveOutcome = { ok: true, saved: [], failed: [], skipped: [] };

function describe(error: unknown): string {
  if (error instanceof SectionInvalidError) return error.message;
  return getErrorMessage(error);
}

const isDirty = (e: Entry) => e.report.isDirty && !e.justSaved && Boolean(e.handlers.current.save);

/** Save order: an explicit `order` first, by number; then the rest in the order they mounted. */
function bySaveOrder(a: Entry, b: Entry): number {
  const ao = a.report.order;
  const bo = b.report.order;
  if (ao !== undefined && bo !== undefined && ao !== bo) return ao - bo;
  if (ao !== undefined && bo === undefined) return -1;
  if (ao === undefined && bo !== undefined) return 1;
  return a.seq - b.seq;
}

/** Headings in page order when they are on the page, else in the order they were added. */
function byPagePosition(a: Anchor & { seq: number }, b: Anchor & { seq: number }): number {
  if (a.element && b.element && a.element !== b.element) {
    const pos = a.element.compareDocumentPosition(b.element);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  }
  return a.seq - b.seq;
}

function indexState(sections: readonly SectionView[]): { state: IndexState; missing: number } {
  if (sections.some((s) => s.error)) return { state: "error", missing: 0 };
  const missing = sections.reduce((n, s) => n + Math.max(0, s.completeness?.missing ?? 0), 0);
  if (missing > 0) return { state: "missing", missing };
  const reported = sections.filter((s) => s.completeness);
  // Nothing in the section says how complete it is: a tick would claim what nobody checked.
  if (reported.length === 0) return { state: "neutral", missing: 0 };
  if (reported.every((s) => s.completeness?.empty)) return { state: "empty", missing: 0 };
  return { state: "done", missing: 0 };
}

export function createSaveStore(initial: SaveStoreOptions = {}): SaveStore {
  let options = initial;
  const entries = new Map<string, Entry>();
  const anchors = new Map<string, Anchor & { seq: number }>();
  const listeners = new Set<() => void>();
  let seq = 0;
  let running: Promise<SaveOutcome> | null = null;
  let state = build();

  function build(): ScopeState {
    const sorted = [...entries.values()].sort(bySaveOrder);
    const sections: SectionView[] = sorted.map((e) => ({
      id: e.id,
      group: e.report.group ?? e.id,
      label: e.report.label,
      dirty: isDirty(e),
      changeCount: isDirty(e) ? Math.max(1, e.report.changeCount ?? 1) : 0,
      order: e.report.order,
      completeness: e.report.completeness,
      error: e.error,
      invalid: e.error !== null && e.invalid,
      saving: e.saving,
    }));
    const index = [...anchors.values()].sort(byPagePosition).map((a) => ({
      id: a.id,
      label: a.label,
      element: a.element,
      ...indexState(sections.filter((s) => s.group === a.id)),
    }));
    return {
      sections,
      dirty: sections.some((s) => s.dirty),
      changeCount: sections.reduce((n, s) => n + s.changeCount, 0),
      saving: running !== null,
      failed: sections.filter((s) => s.error),
      index,
    };
  }

  function emit() {
    state = build();
    for (const l of listeners) l();
  }

  async function run(): Promise<SaveOutcome> {
    const targets = [...entries.values()].filter(isDirty).sort(bySaveOrder);
    const outcome: SaveOutcome = { ok: true, saved: [], failed: [], skipped: [] };
    let stopped = false;
    for (const entry of targets) {
      // A section that left the page while an earlier one saved has nothing to save.
      if (entries.get(entry.id) !== entry) continue;
      if (stopped) {
        outcome.skipped.push(entry.id);
        continue;
      }
      entry.saving = true;
      emit();
      try {
        await entry.handlers.current.save?.();
        entry.error = null;
        entry.invalid = false;
        entry.justSaved = true;
        outcome.saved.push(entry.id);
      } catch (error) {
        entry.error = describe(error);
        entry.invalid = error instanceof SectionInvalidError;
        outcome.failed.push(entry.id);
        if (options.stopOnError) stopped = true;
      } finally {
        entry.saving = false;
      }
    }
    outcome.ok = outcome.failed.length === 0 && outcome.skipped.length === 0;
    return outcome;
  }

  return {
    register(id, handlers) {
      if (entries.has(id) && import.meta.env.DEV) {
        console.error(`SaveScope: two sections share the id "${id}"; give each its own id.`);
      }
      const entry: Entry = {
        id,
        seq: seq++,
        report: { isDirty: false },
        handlers,
        error: null,
        invalid: false,
        saving: false,
        justSaved: false,
      };
      entries.set(id, entry);
      emit();
      return () => {
        if (entries.get(id) === entry) {
          entries.delete(id);
          emit();
        }
      };
    },

    report(id, report) {
      const entry = entries.get(id);
      if (!entry) return;
      entry.report = report;
      // Anything new from the section is the truth again, including changes made after the save.
      entry.justSaved = false;
      // A section put back by hand (or edited back to what was saved) has nothing left to fail.
      if (!report.isDirty) entry.error = null;
      emit();
    },

    anchor(id, label, element) {
      const prev = anchors.get(id);
      const anchor = { id, label, element, seq: prev?.seq ?? seq++ };
      anchors.set(id, anchor);
      emit();
      return () => {
        if (anchors.get(id) === anchor) {
          anchors.delete(id);
          emit();
        }
      };
    },

    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    save() {
      if (running) return running;
      if (![...entries.values()].some(isDirty)) return Promise.resolve(EMPTY_OUTCOME);
      running = run().finally(() => {
        running = null;
        emit();
      });
      emit();
      return running;
    },

    discard() {
      if (running) return;
      for (const entry of [...entries.values()].sort(bySaveOrder)) {
        if (!isDirty(entry) && !entry.error) continue;
        entry.handlers.current.reset?.();
        entry.error = null;
      }
      emit();
    },

    setOptions(next) {
      options = next;
    },
  };
}
