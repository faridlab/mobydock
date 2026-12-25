/** Which way a keyboard move goes between the cells of a bulk-edit table. */
export type BulkMove = "next" | "prev" | "down" | "up";

/** The fields of a table a person can type into, in reading order (the order of the page). */
export function bulkCells(root: HTMLElement): HTMLInputElement[] {
  return Array.from(root.querySelectorAll<HTMLInputElement>("input[data-bulk-cell]")).filter(
    (el) => !el.disabled,
  );
}

/**
 * Moves focus from the cell `from` to its neighbour: the next or previous cell in reading order, or the cell
 * below or above it in the same column (stacked cards keep the same order, so "down" is the next card's same
 * field). Returns whether focus moved; at either end it does not, and the caller decides what that means.
 */
export function moveBulkFocus(root: HTMLElement, from: HTMLElement, move: BulkMove): boolean {
  const cells = bulkCells(root);
  const at = cells.indexOf(from as HTMLInputElement);
  if (at === -1) return false;
  let target: HTMLInputElement | undefined;
  if (move === "next") target = cells[at + 1];
  else if (move === "prev") target = cells[at - 1];
  else {
    const column = from.getAttribute("data-bulk-col");
    const same = (el: HTMLInputElement) => el.getAttribute("data-bulk-col") === column;
    target =
      move === "down" ? cells.slice(at + 1).find(same) : cells.slice(0, at).reverse().find(same);
  }
  if (!target) return false;
  target.focus();
  target.select();
  return true;
}

/**
 * Whether the caret of `input` sits at the edge of what is typed, so an arrow there may move to the next cell
 * (inside the text it moves the caret). A number's currency sign or percent sign is not what is typed: the edge
 * is the first and last digit.
 */
export function caretAtEdge(input: HTMLInputElement, edge: "start" | "end"): boolean {
  const { selectionStart: from, selectionEnd: to, value } = input;
  if (from === null || to === null || from !== to) return false;
  const numeric = input.getAttribute("data-bulk-kind") !== "text";
  const first = numeric ? value.search(/\d/) : -1;
  const last = numeric ? value.search(/\d(?!.*\d)/) : -1;
  if (edge === "start") return from <= (first === -1 ? 0 : first);
  return from >= (last === -1 ? value.length : last + 1);
}
