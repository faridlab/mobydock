/**
 * Naming an editable surface (a rich text editor's `contenteditable`) after a field's label.
 *
 * A `<label for>` only reaches form controls, so a wrapper whose label points at an editor points at nothing:
 * the browser reports a label with no field, and assistive technology reads the editor without a name. The label
 * is drawn as a plain element with an id instead, the editor names itself after it with `aria-labelledby`, and a
 * click on the label still puts the caret in the editor.
 */

/** Attributes for the editable surface: a multi-line text box, named by the label with `labelId` when there is one. */
export function editableNamedBy(labelId: string | undefined): Record<string, string> {
  return {
    role: "textbox",
    "aria-multiline": "true",
    ...(labelId ? { "aria-labelledby": labelId } : {}),
  };
}

/** Props for the field's `Input.Wrapper`: its label as a plain element with `labelId`, focusing the editor on click. */
export function labelForEditable(labelId: string, focus: () => void) {
  return {
    labelElement: "div" as const,
    labelProps: { id: labelId, onClick: focus, style: { cursor: "default" } },
  };
}
