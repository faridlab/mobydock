/**
 * How a generic list screen draws its header, toolbar, rows and footer, chosen by the product once at startup
 * (`setListLook`). Every option defaults to the skeleton's own look, so a product that sets nothing sees no change.
 *
 * - `listMenu`: where the list's own options (columns, row height, import, export) and the way into the trash sit.
 *   `toolbar` (the default): a ⋮ menu at the end of the toolbar, the trash inside it. `header`: beside the create
 *   button in the page header, as a "⋯" button and a trash button of its own (or the trash inside that "⋯" menu, for a
 *   resource that sets `trashIn: "menu"`).
 * - `countLine`: a line under the title saying how many records the list holds, before the resource's blurb
 *   ("24 categories · order sets the place in the shop").
 * - `search`: `compact` (the default) keeps the search box to 260px; `fill` lets it take the toolbar's free width.
 * - `reload`: whether the toolbar draws its reload button (default on). Off, the list still refreshes as before.
 * - `controls`: how the toolbar's filters and sort are drawn. `buttons` (the default): a labelled button each.
 *   `selects`: a select box each, reading "All {filter}" or the value chosen, and "Sort: {order}". `icons`: the
 *   first `filtersInToolbar` filters as select boxes beside the search, then at the toolbar's end three icon
 *   buttons: Filter (a badge with the filters set; a popover that adds one field at a time), Sort (a menu, a dot
 *   when the order is not the opening one) and the list's menu, which moves there from the page header.
 * - `filtersInToolbar`: how many filters the toolbar shows before "More filters". Absent: as many as fit.
 * - `rowActions`: `menu` (the default) puts a row's actions behind a ⋮ button; `icons` draws edit and delete as icon
 *   buttons on the row (any other action stays in a ⋮ menu after them).
 * - `pagination`: `pager` (the default): rows per page with previous and next. `numbered`: "Showing 1–10 of 24" and
 *   numbered page buttons.
 * - `nextMove`: how a row's next move is drawn. `outline` (the default): an outline button whatever the move.
 *   `lead`: a forward move (one that takes the record a step along) is a filled button, and a neutral one the
 *   list offers (`inList: true`, such as "Track" or "View") stays an outline button.
 */
export interface ListLook {
  listMenu: "toolbar" | "header";
  countLine: boolean;
  search: "compact" | "fill";
  reload: boolean;
  controls: "buttons" | "selects" | "icons";
  filtersInToolbar?: number;
  rowActions: "menu" | "icons";
  pagination: "pager" | "numbered";
  nextMove: "outline" | "lead";
}

const DEFAULT_LOOK: ListLook = {
  listMenu: "toolbar",
  countLine: false,
  search: "compact",
  reload: true,
  controls: "buttons",
  rowActions: "menu",
  pagination: "pager",
  nextMove: "outline",
};

let look: ListLook = { ...DEFAULT_LOOK };

/** Choose how lists look; the options not given keep the skeleton's default. */
export function setListLook(next: Partial<ListLook>): void {
  look = { ...DEFAULT_LOOK, ...next };
}

/** How lists look, as the product chose. */
export const listLook = (): ListLook => look;
