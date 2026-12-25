import {
  type HTMLAttributes,
  lazy,
  type ReactNode,
  type RefObject,
  Suspense,
  useLayoutEffect,
  useRef,
} from "react";

/** What a tile spreads on the element a person grabs to move it (a photo, a grip). */
export type SortHandle = HTMLAttributes<HTMLElement> & { "data-sort-handle": true };

export interface SortableGridProps<T> {
  items: readonly T[];
  getId: (item: T) => string;
  /** The tile; `handle` goes on the part that is grabbed, so controls inside the tile keep working. */
  renderItem: (item: T, index: number, handle: SortHandle, dragging: boolean) => ReactNode;
  /** The ids in their new order, and where the moved one went from and to. Not called for a drop in place. */
  onReorder: (ids: string[], move: { from: number; to: number }) => void;
  /** How a tile is named when a move is announced ("Photo 2"). */
  nameOf: (item: T, index: number) => string;
  disabled?: boolean;
  /** Gap between tiles, in px. */
  gap?: number;
  /** The grid's accessible name. */
  label?: string;
  /**
   * How the tiles are laid out: `wrap` (the default) flows them in rows, left to right; `column` stacks them one
   * under another at full width, for a list of rows such as a menu's entries or a page's sections.
   */
  layout?: "wrap" | "column";
}

/** The new order of `ids` after moving the one at `from` to `to`. */
export function reordered(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(to, 0, moved);
  return next;
}

/** Where the person was working inside the grid: which tile, which element in it, and the caret of a text field. */
interface FocusMark {
  tile: number;
  path: number[];
  selection: { start: number; end: number; direction: "forward" | "backward" | "none" } | null;
}

/**
 * Carries the place a person was working from the still grid to the draggable one. The two are different
 * component trees, so the browser drops the focused element when one replaces the other; the still grid notes where
 * focus was as it goes, and the draggable grid puts focus back on the same element as it lands.
 */
export interface FocusHandoff {
  mark: FocusMark | null;
}

/** An internal prop: the draggable grid gets the handoff, so it can restore focus when it replaces the still grid. */
export type SortableGridImplProps<T> = SortableGridProps<T> & { focusHandoff?: FocusHandoff };

function indexIn(element: Element): number {
  return element.parentElement ? Array.from(element.parentElement.children).indexOf(element) : -1;
}

/** Notes which element of `list` has focus, as a route that still leads to its twin in a grid drawn the same way. */
function noteFocus(list: HTMLElement | null): FocusMark | null {
  const active = list?.ownerDocument.activeElement;
  if (!list || !active || active === list || !list.contains(active)) return null;
  const path: number[] = [];
  let node: Element = active;
  while (node.parentElement && node.parentElement !== list) {
    path.unshift(indexIn(node));
    node = node.parentElement;
  }
  if (!node.parentElement) return null;
  let selection: FocusMark["selection"] = null;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    try {
      if (active.selectionStart !== null && active.selectionEnd !== null) {
        selection = {
          start: active.selectionStart,
          end: active.selectionEnd,
          direction: active.selectionDirection ?? "none",
        };
      }
    } catch {
      // An input with no caret to read (a number or an email field) keeps focus without one.
    }
  }
  return { tile: indexIn(node), path, selection };
}

/** Puts focus back on the element `mark` points at, when nothing else has taken focus since. */
function restoreFocus(list: HTMLElement | null, mark: FocusMark | null): void {
  if (!list || !mark) return;
  const doc = list.ownerDocument;
  if (doc.activeElement && doc.activeElement !== doc.body) return;
  let target: Element | undefined = list.children[mark.tile];
  for (const step of mark.path) target = target?.children[step];
  if (!(target instanceof HTMLElement)) return;
  target.focus({ preventScroll: true });
  const { selection } = mark;
  if (selection && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
    try {
      target.setSelectionRange(selection.start, selection.end, selection.direction);
    } catch {
      // The field is of a kind with no caret; focus alone is the best that can be done.
    }
  }
}

/** Gives the draggable grid's list the focus the still grid held, once, as it lands. */
export function useRestoreFocus(
  list: RefObject<HTMLElement | null>,
  handoff: FocusHandoff | undefined,
): void {
  useLayoutEffect(() => {
    if (!handoff?.mark) return;
    const { mark } = handoff;
    handoff.mark = null;
    restoreFocus(list.current, mark);
  }, [list, handoff]);
}

type Grid = <T>(props: SortableGridImplProps<T>) => ReactNode;

// The drag-and-drop library is fetched with the first grid that is drawn, not with the first load: a person who never
// reorders anything never downloads it, and the shared parts that name this grid cost the start page nothing.
const Draggable = lazy(() =>
  import("./SortableGridImpl").then((m) => ({ default: m.SortableGridImpl as Grid })),
) as unknown as Grid;

/**
 * Tiles a person puts in order by dragging them: with a mouse (a short move starts a drag, so a click stays a
 * click), by touch (press and hold, so the page still scrolls under a finger) or with the keyboard (Space on a
 * tile's handle, arrows to move, Space to drop, Escape to cancel). Each move is announced in words for a screen
 * reader. The grid wraps, or stacks its tiles in a column (`layout`); either way the order is a single list, read
 * left to right and row by row.
 *
 * Until the drag-and-drop part has arrived the tiles are drawn in place, laid out exactly as they will be, so
 * nothing moves when it lands; only the dragging waits for it. A person who has started typing in a tile by then
 * keeps the cursor: focus and the caret go back to the same field in the same tile as the dragging grid lands.
 */
export function SortableGrid<T>(props: SortableGridProps<T>) {
  const handoff = useRef<FocusHandoff>({ mark: null });
  return (
    <Suspense fallback={<StillGrid {...props} handoff={handoff.current} />}>
      <Draggable {...props} focusHandoff={handoff.current} />
    </Suspense>
  );
}

/** The grid as it looks with no dragging yet: the same list, the same layout, handles with nothing behind them. */
function StillGrid<T>({
  items,
  getId,
  renderItem,
  disabled = false,
  gap = 16,
  label,
  layout = "wrap",
  handoff,
}: SortableGridProps<T> & { handoff: FocusHandoff }) {
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const element = list.current;
    // The grid is replaced, not updated, when the dragging part arrives: note where focus is as this one goes.
    return () => {
      handoff.mark = noteFocus(element);
    };
  }, [handoff]);
  const handle = {
    "data-sort-handle": true,
    style: { cursor: disabled ? undefined : "grab", touchAction: "manipulation" },
  } as unknown as SortHandle;
  return (
    <ol
      ref={list}
      aria-label={label}
      data-layout={layout}
      style={{
        display: "flex",
        flexDirection: layout === "column" ? "column" : "row",
        flexWrap: layout === "column" ? "nowrap" : "wrap",
        gap,
        listStyle: "none",
        margin: 0,
        padding: 0,
      }}
    >
      {items.map((item, index) => (
        <li key={getId(item)} style={{ position: "relative" }}>
          {renderItem(item, index, handle, false)}
        </li>
      ))}
    </ol>
  );
}
