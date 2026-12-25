/**
 * How a record page is laid out, chosen by the product once at startup (`setRecordLook`).
 *
 * - `sheet` (the default): the record's band with its facts and tabs (its collections, its history), and the fields
 *   as a sheet whose values are edited in place.
 * - `cards`: a page heading with a back button, the way there and the record's moves (Delete, Edit); the fields in
 *   a read-only card per section, a "Summary" card beside them (how many of each collection hang off the record,
 *   each a link to that list, and when it was made and last changed), and the record's context under it. "Edit"
 *   turns the cards' values into the same in-place inputs as the sheet until "Done"; a list's edit button opens the
 *   record that way.
 */
export interface RecordLook {
  layout: "sheet" | "cards";
}

const DEFAULT_LOOK: RecordLook = { layout: "sheet" };

let look: RecordLook = { ...DEFAULT_LOOK };

/** Choose how record pages are laid out; the options not given keep the skeleton's default. */
export function setRecordLook(next: Partial<RecordLook>): void {
  look = { ...DEFAULT_LOOK, ...next };
}

/** How record pages are laid out, as the product chose. */
export const recordLook = (): RecordLook => look;
