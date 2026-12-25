/**
 * How a record's moves ask before they run, chosen by the product once at startup (`setActionLook`).
 *
 * - `dialog`: `brief` (the default) heads the dialog with the move's name and the record under it, then a brief of
 *   the record (its name, its figures, what the move does) above the fields. `plain` puts the question first: a
 *   move that only asks to confirm is a small dialog with a round mark (`RecordAction.icon`, coloured by
 *   `tone`), the question (`RecordAction.title`, else the move's name) and what it does, and its two buttons; a
 *   move that takes fields gets the question as its header with a close button, what it does under it, then the
 *   fields. The answer (done, or refused in the service's words) is said in the same dialog either way.
 */
export interface ActionLook {
  dialog: "brief" | "plain";
}

const DEFAULT_LOOK: ActionLook = { dialog: "brief" };

let look: ActionLook = { ...DEFAULT_LOOK };

/** Choose how moves ask before they run; the options not given keep the skeleton's default. */
export function setActionLook(next: Partial<ActionLook>): void {
  look = { ...DEFAULT_LOOK, ...next };
}

/** How moves ask, as the product chose. */
export const actionLook = (): ActionLook => look;
