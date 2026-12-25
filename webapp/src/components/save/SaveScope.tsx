import { useBlocker, useRouter } from "@tanstack/react-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import { useFormState } from "react-hook-form";
import { ApiError } from "@/lib/api/client";
import { t } from "@/lib/i18n/core";
import { askChoice } from "../confirm";
import { useReadOnly } from "../page/ReadOnlyScope";
import {
  createSaveStore,
  type SaveStore,
  type ScopeState,
  type SectionCompleteness,
  type SectionHandlers,
  SectionInvalidError,
  type SectionView,
} from "./saveStore";

const ScopeContext = createContext<SaveStore | null>(null);

/** The heading a section registers under when it names no id of its own (set by `SettingsSection`). */
export const SectionContext = createContext<{ id: string; label?: string } | null>(null);

/**
 * One page's save: every section inside registers its changes here, one `SaveBar` saves them, and the page
 * warns before the person leaves with changes unsaved (a confirm dialog for a move inside the app, the
 * browser's own prompt for a reload or a closed tab). Cmd+S or Ctrl+S saves.
 *
 * Drawers and dialogs are not sections: they keep their own button and save on their own.
 */
export function SaveScope({
  children,
  stopOnError = false,
  guard = true,
  hotkey = true,
}: {
  children?: ReactNode;
  /** Stop at the first failed section, for saves that build on each other (a later step needs an earlier id). */
  stopOnError?: boolean;
  /** Warn before leaving with unsaved changes. On by default. */
  guard?: boolean;
  /** Save on Cmd+S / Ctrl+S. On by default. */
  hotkey?: boolean;
}) {
  const [store] = useState(() => createSaveStore({ stopOnError }));
  useEffect(() => store.setOptions({ stopOnError }), [store, stopOnError]);
  // Read without the router's own warning: a scope can stand outside one (a test, an embedded editor).
  const router = useRouter({ warn: false });
  return (
    <ScopeContext.Provider value={store}>
      {children}
      {hotkey ? <SaveHotkey store={store} /> : null}
      {guard ? <UnloadGuard store={store} /> : null}
      {guard && router ? <RouterLeaveGuard store={store} /> : null}
    </ScopeContext.Provider>
  );
}

function useStore(): SaveStore {
  const store = useContext(ScopeContext);
  if (!store) throw new Error("A save section must sit inside a SaveScope (or a SettingsPage).");
  return store;
}

function useScopeState(store: SaveStore): ScopeState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/**
 * The scope's state and its two actions, for a bar or a control of a screen's own (the product editor's
 * "Simpan & tampilkan"). `save` resolves with what saved and what failed.
 */
export function useSaveScope() {
  const store = useStore();
  const state = useScopeState(store);
  return { ...state, save: store.save, discard: store.discard };
}

/** The scope's state when there is one, else null: for parts that also stand outside a scope. */
export function useOptionalSaveScope(): ScopeState | null {
  const store = useContext(ScopeContext);
  const read = () => store?.getState() ?? null;
  return useSyncExternalStore(store?.subscribe ?? noopSubscribe, read, read);
}
const noopSubscribe = () => () => {};

export interface SaveSectionInput extends SectionHandlers {
  /** Unique in the scope. Inside a `SettingsSection` it may be left out, and the section's id is used. */
  id?: string;
  label?: string;
  isDirty: boolean;
  changeCount?: number;
  order?: number;
  completeness?: SectionCompleteness;
}

export interface SaveSectionStatus {
  /** Why the last save failed, in words, or null. */
  error: string | null;
  saving: boolean;
  dirty: boolean;
}

/**
 * Register a part of the page that holds edits. Works with any state: say whether it is dirty and how many
 * changes it holds, and hand over how to save and how to put it back. Returns the section's save status, so it
 * can show its own error.
 *
 *   const [name, setName] = useState(saved.name);
 *   useSaveSection({
 *     id: "name", label: "Store name",
 *     isDirty: name !== saved.name,
 *     save: () => api.rename(name),
 *     reset: () => setName(saved.name),
 *   });
 */
export function useSaveSection(input: SaveSectionInput): SaveSectionStatus {
  const store = useStore();
  const enclosing = useContext(SectionContext);
  // A part the caller may not change holds nothing for the bar to save.
  const readOnly = useReadOnly();
  const id = input.id ?? enclosing?.id;
  if (!id) throw new Error("useSaveSection needs an id outside a SettingsSection.");
  const group = enclosing?.id ?? id;
  const label = input.label ?? enclosing?.label;

  // The latest functions, read when the bar runs them, so a save never closes over stale values.
  const handlers = useRef<SectionHandlers>({});
  handlers.current = { save: input.save, reset: input.reset };

  useLayoutEffect(() => store.register(id, handlers), [store, id]);

  const missing = input.completeness?.missing;
  const empty = input.completeness?.empty;
  const reported = input.completeness !== undefined;
  useLayoutEffect(() => {
    store.report(id, {
      group,
      label,
      isDirty: input.isDirty && !readOnly,
      changeCount: input.changeCount,
      order: input.order,
      completeness: reported ? { missing, empty } : undefined,
    });
  }, [
    store,
    id,
    group,
    label,
    input.isDirty,
    readOnly,
    input.changeCount,
    input.order,
    reported,
    missing,
    empty,
  ]);

  const state = useScopeState(store);
  const view = state.sections.find((s) => s.id === id);
  return { error: view?.error ?? null, saving: view?.saving ?? false, dirty: view?.dirty ?? false };
}

/** The sections registered under one heading, for that heading to show their errors. */
export function useGroupSections(group: string): readonly SectionView[] {
  const state = useOptionalSaveScope();
  return state ? state.sections.filter((s) => s.group === group) : [];
}

/**
 * Mark an element as a heading of the section index. `SettingsSection` does this itself; a long editor of its
 * own cards calls it with each card's id and name, and attaches the returned ref.
 */
export function useSectionAnchor(id: string, label: string) {
  const store = useContext(ScopeContext);
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!store) return;
    // Marked so the page can keep a sticky index from covering the heading it scrolls to.
    element?.setAttribute("data-section-anchor", id);
    return store.anchor(id, label, element);
  }, [store, id, label, element]);
  return setElement;
}

/** Count the changed leaves of react-hook-form's `dirtyFields`. */
export function countDirty(fields: unknown): number {
  if (fields === true) return 1;
  if (!fields || typeof fields !== "object") return 0;
  return Object.values(fields).reduce<number>((n, v) => n + countDirty(v), 0);
}

/**
 * Register a react-hook-form form as a section: dirty from `formState`, the change count from the changed
 * fields, Save through `handleSubmit` (an invalid form fails the section and marks its fields), and Discard
 * through `reset`. `onSave` gets the values; what it returns (or the values themselves) becomes the new saved
 * state. A refusal that names fields (`ApiError.fieldErrors`) is put on those fields.
 *
 *   const form = useForm({ defaultValues: store });
 *   useFormSaveSection(form, { label: "Contact", onSave: (v) => api.updateStore(v) });
 */
export function useFormSaveSection<T extends FieldValues>(
  form: UseFormReturn<T>,
  opts: {
    id?: string;
    label?: string;
    order?: number;
    completeness?: SectionCompleteness;
    // biome-ignore lint/suspicious/noConfusingVoidType: an onSave that returns nothing keeps the values it sent
    onSave: (values: T) => Promise<T | undefined | void> | T | undefined | void;
  },
): SaveSectionStatus {
  const { isDirty, dirtyFields } = useFormState({ control: form.control });
  const onSave = opts.onSave;
  const save = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        void form.handleSubmit(
          async (values) => {
            try {
              const next = await onSave(values);
              form.reset((next ?? values) as T);
              resolve();
            } catch (error) {
              putFieldErrors(form, error);
              reject(error);
            }
          },
          () => reject(new SectionInvalidError()),
        )();
      }),
    [form, onSave],
  );
  return useSaveSection({
    id: opts.id,
    label: opts.label,
    order: opts.order,
    completeness: opts.completeness,
    isDirty,
    changeCount: Math.max(1, countDirty(dirtyFields)),
    save,
    reset: () => form.reset(),
  });
}

function putFieldErrors<T extends FieldValues>(form: UseFormReturn<T>, error: unknown) {
  if (!(error instanceof ApiError) || !error.fieldErrors) return;
  const values = form.getValues() as Record<string, unknown>;
  for (const [name, message] of Object.entries(error.fieldErrors)) {
    if (name in values) {
      form.setError(name as Parameters<typeof form.setError>[0], { type: "server", message });
    }
  }
}

/** Cmd+S / Ctrl+S saves the scope. Not inside a dialog or drawer: that one saves with its own button. */
function SaveHotkey({ store }: { store: SaveStore }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s")
        return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("[role='dialog']")) return;
      // Kept from the browser's own "Save page as" while this page has its own save.
      e.preventDefault();
      if (store.getState().dirty) void store.save();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);
  return null;
}

/** The browser's own prompt on a reload, a closed tab or a typed address, while anything is unsaved. */
function UnloadGuard({ store }: { store: SaveStore }) {
  useUnloadPrompt(useScopeState(store).dirty);
  return null;
}

/** The browser's own prompt on a reload, a closed tab or a typed address, while `dirty` holds. */
function useUnloadPrompt(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers show the prompt only when this is set.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
}

/**
 * A move inside the app while anything is unsaved asks first: save and go, discard and go, or stay. A save
 * that fails keeps the person on the page with the failure showing. A screen that navigates on purpose after
 * its own save passes `ignoreBlocker: true` to `navigate`.
 */
function RouterLeaveGuard({ store }: { store: SaveStore }) {
  const dirty = useScopeState(store).dirty;
  const asking = useRef<Promise<boolean> | null>(null);
  const shouldBlockFn = useCallback(async () => {
    if (!store.getState().dirty) return false;
    // A second click while the question is open waits for the same answer instead of asking twice.
    if (asking.current) return true;
    asking.current = (async () => {
      const choice = await askLeave(store.getState().changeCount);
      if (choice === "save") return !(await store.save()).ok;
      if (choice === "discard") {
        store.discard();
        return false;
      }
      return true;
    })();
    try {
      return await asking.current;
    } finally {
      asking.current = null;
    }
  }, [store]);
  useLeaveBlocker(shouldBlockFn, !dirty);
  return null;
}

function askLeave(count: number) {
  return askChoice({
    title: t("shared.leave.title"),
    body: t("shared.leave.body", { count }),
    cancelLabel: t("shared.leave.stay"),
    choices: [
      { value: "discard", label: t("shared.leave.discard") },
      { value: "save", label: t("shared.leave.save"), primary: true },
    ],
  });
}

/**
 * The leave warning without a save scope, for a page that saves with a button of its own and cannot save on the
 * way out (a create form, whose save opens the new record): while `when` holds, a move inside the app asks to
 * stay or to leave without the typed values, and a reload or a closed tab gets the browser's own prompt. A screen
 * that navigates on purpose after its own save passes `ignoreBlocker: true` to `navigate`.
 *
 *   const [dirty, setDirty] = useState(false);
 *   <LeaveGuard when={dirty} />
 */
export function LeaveGuard({ when }: { when: boolean }) {
  useUnloadPrompt(when);
  // Read without the router's own warning: a guarded form can stand outside one (a test, a dialog).
  const router = useRouter({ warn: false });
  return router ? <RouterLeaveAsk when={when} /> : null;
}

function RouterLeaveAsk({ when }: { when: boolean }) {
  const asking = useRef<Promise<boolean> | null>(null);
  const shouldBlockFn = useCallback(async () => {
    // A second click while the question is open waits for the same answer instead of asking twice.
    asking.current ??= askChoice({
      title: t("shared.leave.title"),
      body: t("shared.leave.bodyTyped"),
      cancelLabel: t("shared.leave.stay"),
      choices: [{ value: "leave", label: t("shared.leave.leave"), primary: true }],
    }).then((choice) => choice !== "leave");
    try {
      return await asking.current;
    } finally {
      asking.current = null;
    }
  }, []);
  useLeaveBlocker(shouldBlockFn, !when);
  return null;
}

/** The router's blocker, off while the page is clean; the unload prompt is `UnloadGuard`'s. */
function useLeaveBlocker(shouldBlockFn: () => Promise<boolean>, disabled: boolean) {
  useBlocker({ shouldBlockFn, enableBeforeUnload: false, disabled });
}
