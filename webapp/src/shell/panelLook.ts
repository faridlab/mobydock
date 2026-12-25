/**
 * How a record opened from a list is shown, chosen by the product once at startup (`setPanelLook`).
 *
 * - `chrome`: `beside` (the default) is the record panel: a card beside the screen holding the records opened as
 *   tabs, stepped through with J and K, resized by its edge. `drawer` shows one record at a time in a sheet that
 *   slides over the screen from the right with a scrim behind it: a header with a quiet eyebrow ("Order
 *   details"), the record's name, a line under it (`identity.byline`, else the subtitle), its status and the moves
 *   placed in the header as icon buttons, beside a close button; the record's sections; and a footer with the
 *   moves placed there and the lead move filled (`RecordAction.place`). Opening another record replaces it.
 * - `width`: the drawer's width in pixels (default 520).
 */
export interface PanelLook {
  chrome: "beside" | "drawer";
  width: number;
}

const DEFAULT_LOOK: PanelLook = { chrome: "beside", width: 520 };

let look: PanelLook = { ...DEFAULT_LOOK };

/** Choose how an opened record is shown; the options not given keep the skeleton's default. */
export function setPanelLook(next: Partial<PanelLook>): void {
  look = { ...DEFAULT_LOOK, ...next };
}

/** How an opened record is shown, as the product chose. */
export const panelLook = (): PanelLook => look;
