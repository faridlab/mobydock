/**
 * How a create or edit form lays its fields out, chosen by the product once at startup (`setFormLayout`).
 *
 * - `stacked` (the default): one column, each field's label above its input and its hint under it, sections
 *   headed by a rule.
 * - `label-left`: each section is a card with its title and description in a header; each field is a row with
 *   the label on the left (its name, a "Required" or "Optional" tag, and the field's hint under it) and the input
 *   on the right. Suited to a wide desktop form a person fills once.
 *
 * The record screen's in-place editing keeps its own label-and-value rows whatever the form layout.
 */
export type FormLayout = "stacked" | "label-left";

const LAYOUTS: readonly FormLayout[] = ["stacked", "label-left"];

let layout: FormLayout = "stacked";

/** Choose the form layout. A name the skeleton does not know keeps the default. */
export function setFormLayout(next: FormLayout): void {
  layout = LAYOUTS.includes(next) ? next : "stacked";
}

/** The form layout the product chose, `stacked` when it chose none. */
export const formLayout = (): FormLayout => layout;

/**
 * What surrounds the create form, chosen by the product once at startup (`setFormChrome`); every option is off by
 * default.
 *
 * - `trail`: a square back button beside the title and the way there above it ("Products › Categories").
 * - `saveAndAddAnother`: a "Save and add another" tick box in the save bar; ticked, a saved record leaves a fresh
 *   form rather than opening the new record.
 * - `plainSave`: the submit reads "Save" rather than "Save {noun}".
 * - `titleFromCreateLabel`: the page is titled with the resource's create button words (`createLabel`, "Add
 *   Category") where it has them, rather than "New {noun}".
 */
export interface FormChrome {
  trail: boolean;
  saveAndAddAnother: boolean;
  plainSave: boolean;
  titleFromCreateLabel: boolean;
}

const DEFAULT_CHROME: FormChrome = {
  trail: false,
  saveAndAddAnother: false,
  plainSave: false,
  titleFromCreateLabel: false,
};

let chrome: FormChrome = { ...DEFAULT_CHROME };

/** Choose what surrounds the create form; the options not given stay off. */
export function setFormChrome(next: Partial<FormChrome>): void {
  chrome = { ...DEFAULT_CHROME, ...next };
}

/** What surrounds the create form, as the product chose. */
export const formChrome = (): FormChrome => chrome;
