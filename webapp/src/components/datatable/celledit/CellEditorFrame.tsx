import { Box } from "@mantine/core";
import {
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
} from "react";
import s from "./cellEditor.module.css";

/**
 * THE FRAME EVERY CELL EDITOR SITS IN, built-in or a resource's own.
 *
 * A cell editor is only the input: a text box, a number, a select. Everything around it is the same for every
 * kind and lives here, so a custom editor gets it by sitting in the frame:
 *
 * - **Keyboard.** Enter saves; Escape puts the value back; Tab saves and opens the next editable cell, Shift+Tab
 *   the previous one. In long text Enter writes a new line and Ctrl/Cmd+Enter saves. A key pressed inside an
 *   editor's popup (a calendar, a list of options) belongs to the popup, except Escape.
 * - **Blur.** Leaving the editor saves what it holds, whatever its kind. Moving into its own popup is not
 *   leaving it.
 * - **The row underneath.** A click inside the editor never reaches the row, so editing a cell never opens the
 *   record (`data-cell-editor` is what the table's row guard looks for).
 * - **Errors.** What the service refused the value for shows under the field, with the field ringed in red.
 * - **Layout.** In a cell the value it replaces stays in the layout, hidden, and the editor floats over it, so the
 *   column never changes width; in the phone's edit sheet it is a labelled 44px field.
 *
 * The editor reads all of it from `useCellEditor()`: the draft, the error, whether a save is in flight, and the
 * props to spread on a Mantine input (`fieldProps`).
 */

/** Where an editor is drawn: over a list cell, or as a row of the phone's edit sheet. */
export type CellEditorVariant = "cell" | "sheet";

/** What an editor can read and do. `useCellEditor()` returns it. */
export interface CellEditorApi {
  /** The value the record holds now. */
  value: unknown;
  /** What the editor holds: the value until the person changes it. */
  draft: unknown;
  /** Change what the editor holds without saving it. */
  setDraft: (next: unknown) => void;
  /**
   * Save `next`, or the draft when called with none, and close. `then.move` opens the next (1) or previous (-1)
   * editable cell once this one is saved. In the edit sheet it saves the whole sheet.
   */
  commit: (next?: unknown, then?: { move?: 1 | -1 }) => void;
  /** A value chosen from a list: saved at once in a cell, held as the draft in the sheet. */
  pick: (next: unknown) => void;
  /** Put the value back and close. */
  cancel: () => void;
  /** What the last save was refused for; null when nothing is wrong. */
  error: string | null;
  /** A save is in flight. */
  pending: boolean;
  variant: CellEditorVariant;
  /** The snake_case field being edited. */
  field: string;
  /** The field's name in words, for the sheet's label and an editor's accessible name. */
  label?: string;
  /** Long text: Enter writes a new line, Ctrl/Cmd+Enter saves. */
  multiline?: boolean;
}

/** Props to spread on a Mantine input so it looks and behaves like every other cell editor. */
export interface CellFieldProps {
  size: "sm" | "md";
  classNames: { input: string };
  disabled: boolean;
  error: boolean | undefined;
  autoFocus: boolean;
  "aria-label"?: string;
  "aria-invalid": boolean;
  "aria-describedby"?: string;
  style: { width: string; minWidth: number };
}

const CellEditorContext = createContext<(CellEditorApi & { errorId: string }) | null>(null);

/**
 * Everything an editor needs from the frame it sits in: the draft, the error, whether a save is in flight,
 * `commit`/`pick`/`cancel`, and `fieldProps` for a Mantine input. Only valid inside a `CellEditorFrame`.
 */
export function useCellEditor(): CellEditorApi & { fieldProps: CellFieldProps } {
  const api = useContext(CellEditorContext);
  if (!api) throw new Error("useCellEditor() is only valid inside a CellEditorFrame");
  const sheet = api.variant === "sheet";
  return {
    ...api,
    fieldProps: {
      size: sheet ? "md" : "sm",
      classNames: { input: sheet ? s.sheetInput : s.cellInput },
      disabled: api.pending,
      error: api.error ? true : undefined,
      // A cell opens on purpose and is typed into at once; a sheet opens on its first field only.
      autoFocus: !sheet,
      "aria-label": api.label,
      "aria-invalid": Boolean(api.error),
      "aria-describedby": api.error ? api.errorId : undefined,
      style: { width: "100%", minWidth: 0 },
    },
  };
}

/** The event a cell listens for to open its editor (sent by Tab from the cell before it). */
export const OPEN_CELL_EVENT = "bb-cell-open";

/**
 * Open the editable cell after (1) or before (-1) the one `from` sits in, in reading order across the table's
 * rows. The cells are the elements marked `data-editable-cell`, within the nearest `data-cell-grid` (a table)
 * or, failing one, the document.
 */
export function openNeighbourCell(from: Element | null, dir: 1 | -1): boolean {
  const own = from?.closest("[data-editable-cell]");
  if (!own) return false;
  const root = own.closest("[data-cell-grid]") ?? own.ownerDocument;
  const all = [...root.querySelectorAll("[data-editable-cell]")];
  const next = all[all.indexOf(own) + dir];
  if (!next) return false;
  next.dispatchEvent(new CustomEvent(OPEN_CELL_EVENT));
  return true;
}

/** Whether an element sits in a popup an editor opened (Mantine draws those in a portal). */
const inPopup = (el: Element | null): boolean => Boolean(el?.closest("[data-portal]"));

const stopClick = (e: MouseEvent) => e.stopPropagation();

export interface CellEditorFrameProps {
  api: CellEditorApi;
  children: ReactNode;
  /** The value the cell showed, held in place under a cell editor so the column keeps its width. */
  presenter?: ReactNode;
  /** The narrowest the editor may be, in pixels (a select needs room for its words). Default: the cell's width. */
  minWidth?: number;
}

/** The frame around a cell editor (see the top of this file). */
export function CellEditorFrame({ api, children, presenter, minWidth }: CellEditorFrameProps) {
  const root = useRef<HTMLDivElement>(null);
  const errorId = useId();
  // A press inside the editor's own popup that lands on nothing focusable blurs the field with no target;
  // it is still inside the editor and must not save.
  const pressedInside = useRef(false);
  const cell = api.variant === "cell";

  useEffect(() => {
    if (!cell) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      pressedInside.current = Boolean(
        target && (root.current?.contains(target) || inPopup(target)),
      );
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [cell]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!cell) {
      // In the sheet Enter saves the sheet; Escape is the sheet's own (it closes it).
      if (e.key === "Enter" && !api.multiline && !e.defaultPrevented && !expanded(e.target)) {
        e.preventDefault();
        api.commit();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      api.cancel();
      return;
    }
    // Keys pressed in a popup (the calendar's time field, a list of options) are the popup's.
    const own = e.target instanceof Node && root.current?.contains(e.target);
    if (!own) return;
    if (e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      api.commit(undefined, { move: e.shiftKey ? -1 : 1 });
      return;
    }
    if (e.key === "Enter") {
      // A list that is open takes Enter to choose its option, which saves through `pick`.
      if (e.defaultPrevented || expanded(e.target)) return;
      if (api.multiline && !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      api.commit();
    }
  };

  const onBlur = (e: FocusEvent) => {
    if (!cell) return;
    const to = e.relatedTarget instanceof Element ? e.relatedTarget : null;
    if (to && (root.current?.contains(to) || inPopup(to))) return;
    if (!to && pressedInside.current) {
      pressedInside.current = false;
      return;
    }
    api.commit();
  };

  const value = { ...api, errorId };
  const error = api.error ? (
    <div id={errorId} role="alert" className={cell ? s.error : s.sheetError}>
      {api.error}
    </div>
  ) : null;

  if (!cell) {
    return (
      <CellEditorContext.Provider value={value}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: forwards the keys of the field inside it */}
        <div className={s.sheetField} data-cell-editor onKeyDown={onKeyDown}>
          {api.label ? <span className={s.sheetLabel}>{api.label}</span> : null}
          {children}
          {error}
        </div>
      </CellEditorContext.Provider>
    );
  }

  return (
    <CellEditorContext.Provider value={value}>
      <Box
        ref={root}
        className={s.frame}
        // Marked so the row's click guard knows it; the click is stopped too, for popups in a portal whose
        // clicks still bubble through the React tree to the row.
        data-cell-editor
        onClick={stopClick}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        {/* The footprint: hidden rather than removed, so an empty cell keeps its row height. */}
        <Box aria-hidden className={s.footprint}>
          {presenter ?? " "}
        </Box>
        <Box
          className={s.float}
          // Centred on the cell, at least as wide as it: where a narrow column is too small for the editor it
          // grows to both sides, into the neighbouring cells' own gutters, not over their values.
          style={{
            left: "50%",
            transform: "translate(-50%, -50%)",
            minWidth: minWidth ? `max(100%, ${minWidth}px)` : "100%",
          }}
        >
          {children}
          {error}
        </Box>
      </Box>
    </CellEditorContext.Provider>
  );
}

/** A combobox or picker whose list is open: its Enter chooses, it does not save. */
function expanded(target: EventTarget | null): boolean {
  return target instanceof Element && target.getAttribute("aria-expanded") === "true";
}
