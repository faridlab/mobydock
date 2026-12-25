import { t } from "@/lib/i18n/core";
import { unreadableFields } from "./fieldPermissions";
import { isImageField } from "./imageFields";
import { deriveFields, HIDDEN_BY_DEFAULT } from "./introspect";
import { callerMay } from "./permissions";
import { isOpaqueReference } from "./relations";
import type { AnyResourceDescriptor, CellEditor, CellEditorSpec, FieldKind } from "./types";

/**
 * WHICH LIST CELLS CAN BE EDITED IN PLACE, and how.
 *
 * Direct editing is ON by default. The engine renders hundreds of entities, so a
 * per-entity opt-in list means the feature is dark everywhere until someone
 * remembers to author it — which is exactly what happened: the inline editor
 * shipped with per-kind editors, a single-field PATCH path and tests, and not one
 * resource ever declared the field list that switches it on.
 *
 * The default therefore comes from what the schema already says: a field the
 * update contract accepts, that isn't audit plumbing, isn't somebody else's
 * identifier, and has an editor for its kind. A resource narrows that with
 * `readOnlyFields`, or replaces it outright with an explicit `editableFields`
 * whitelist.
 *
 * This module is pure (no React) so the policy is unit-testable on its own —
 * `columns.tsx` renders what it decides.
 */

/** Kinds with an in-row editor (see `src/components/datatable/celledit/*`). */
export const INLINE_EDIT_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>([
  "string",
  "text",
  "number",
  "boolean",
  "enum",
  "date",
  "relation",
]);

/**
 * Kinds no cell is big enough to hold — edited in a dialog over the row, which
 * renders the same specialized form input the record's own form would use.
 */
export const DIALOG_EDIT_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>(["json"]);

/** A bare token string is sugar for `{ input: token }`. */
export function normalizeEditor(spec: CellEditorSpec | undefined): CellEditor | undefined {
  if (spec == null) return undefined;
  return typeof spec === "string" ? { input: spec } : spec;
}

/** The custom editor a resource declared for a field, if any. */
export function editorOf(d: AnyResourceDescriptor, field: string): CellEditor | undefined {
  return normalizeEditor(d.editors?.[field]);
}

/**
 * How a field is edited: in the row, in a dialog, or not at all.
 *
 * A declared editor picks the mode when it says so; otherwise the kind decides,
 * and a kind with no editor either way is read-only. A custom `component` with
 * no stated mode edits in the row — it was written for that cell.
 */
export function editModeOf(
  kind: FieldKind,
  editor?: CellEditor,
  field?: string,
): "inline" | "dialog" | undefined {
  if (editor?.mode) return editor.mode;
  // A picture is chosen by uploading one, which takes the upload dialog, never a text box in the cell.
  if (field && kind === "string" && !editor?.component && isImageField(field)) return "dialog";
  if (INLINE_EDIT_KINDS.has(kind)) return "inline";
  if (DIALOG_EDIT_KINDS.has(kind)) return "dialog";
  // An editor declared for a kind the engine has no editor for (a uuid, say) is
  // a deliberate choice to make it editable — give it the dialog, which can host
  // any form input.
  return editor ? "dialog" : undefined;
}

/**
 * The fields whose cells accept an edit.
 *
 * `editableFields` (an explicit whitelist, e.g. from a `ResourceOverride`) wins
 * outright. Absent, every eligible field is editable and `readOnlyFields` takes
 * fields back out.
 */
export function editableFieldsOf(d: AnyResourceDescriptor): ReadonlySet<string> {
  // A resource the service writes only through its verbs has no field a
  // generic edit may touch, whatever its update schema accepts.
  if (!writesGenerically(d)) return new Set();
  // …nor does one that takes no change at all (`edits: false`).
  if (d.edits === false) return new Set();
  // A caller who may not update the resource edits no field of it: the service would refuse every write.
  if (!callerMay(d, "update")) return new Set();
  const moved = movedByVerbs(d);
  // A field the caller cannot read is never offered for editing either: the
  // service refuses a write naming it, so an editor would be a refusal in wait.
  const denied = unreadableFields(d);
  if (d.editableFields)
    return new Set(
      d.editableFields.filter(
        (f) => !moved.has(f) && !denied.has(f) && !(d.reorder && f === d.reorder.field),
      ),
    );

  // A field only a verb moves stays read-only: a hand-set status edited as a value
  // would skip the rules the verb enforces (a leave approved without its balance drawn).
  // A place set by dragging (`reorder`) is never typed in: a number edited in one cell reorders nothing else.
  const readOnly = new Set([
    ...(d.readOnlyFields ?? []),
    ...moved,
    ...(d.reorder ? [d.reorder.field] : []),
  ]);
  // Asked of the UPDATE schema: a field it does not accept cannot be PATCHed,
  // whatever the entity says (server-computed columns, immutable keys).
  const patchable = new Set(deriveFields(d.schema.update).map((f) => f.name));

  const editable = new Set<string>();
  for (const meta of deriveFields(d.schema.entity ?? d.schema.update)) {
    if (!patchable.has(meta.name)) continue;
    if (HIDDEN_BY_DEFAULT.has(meta.name)) continue;
    if (readOnly.has(meta.name)) continue;
    if (denied.has(meta.name)) continue;
    // An identifier another system owns — the form engine already refuses to
    // offer a picker for one, and a cell must not offer to retype it.
    if (isOpaqueReference(d, meta.name)) continue;
    if (!editModeOf(meta.kind, editorOf(d, meta.name))) continue;
    editable.add(meta.name);
  }
  return editable;
}

/**
 * Which list cells edit in place, webapp-wide.
 *
 * - `"all"` (the default): every field `editableFieldsOf` allows is edited in its cell, and a resource takes
 *   fields back out with `readOnlyFields`. Nothing has to be authored for a list to be editable.
 * - `"named"`: a cell edits only when its resource names the field in `cellFields`. A webapp that runs a live
 *   business picks this: a click that changes a price by mistake costs more than the extra click to open the
 *   record, so editing in the list is offered only where it was meant (a price, a stock count, a date).
 *
 * Either way the record page keeps editing every field `editableFieldsOf` allows; this decides the list only.
 */
export type ListEditing = "all" | "named";

let listEditing: ListEditing = "all";

/** Choose how list cells edit, once at startup (`ListEditing`). */
export function setListEditing(mode: ListEditing): void {
  listEditing = mode;
}

/** How list cells edit now (`setListEditing`). */
export const getListEditing = (): ListEditing => listEditing;

/**
 * The fields whose LIST cells accept an edit: the editable fields, narrowed to the resource's `cellFields` when
 * it names some, and to nothing else when the webapp edits named cells only (`setListEditing("named")`). A
 * field named in `cellFields` that the record could not edit either (a verb's status, a field the service
 * refuses) stays read-only: naming it never opens a way around those rules.
 */
export function cellEditableFieldsOf(d: AnyResourceDescriptor): ReadonlySet<string> {
  const editable = editableFieldsOf(d);
  const named = d.cellFields;
  if (!named) return listEditing === "all" ? editable : new Set();
  return new Set(named.filter((f) => editable.has(f)));
}

/** The fields only a verb moves: the configured lifecycle field and every field the
 *  schema's state machines move. */
function movedByVerbs(d: AnyResourceDescriptor): ReadonlySet<string> {
  const moved = new Set(d.stateFields ?? []);
  if (d.lifecycle?.field) moved.add(d.lifecycle.field);
  return moved;
}

/**
 * Whether the generic screens may create, edit, bulk-edit or delete this
 * resource's records (`WritePolicy`). Absent policy is `full`.
 */
export function writesGenerically(d: AnyResourceDescriptor): boolean {
  return (d.writes ?? "full") === "full";
}

/**
 * Why a record's field is not edited in place, in a sentence, read by the same
 * rules as `editableFieldsOf`, one field at a time. Nothing when it can be
 * edited, or when the record says it once for every field (a resource moved
 * only by its verbs).
 */
export function whyReadOnly(d: AnyResourceDescriptor, field: string): string | undefined {
  if (!writesGenerically(d) || d.edits === false) return undefined;
  if (editableFieldsOf(d).has(field)) return undefined;
  if (!callerMay(d, "update")) return t("form.readOnly.permission");
  if (movedByVerbs(d).has(field)) return t("form.readOnly.verbs");
  if (d.editableFields || d.readOnlyFields?.includes(field)) return t("form.readOnly.here");
  const patchable = new Set(deriveFields(d.schema.update).map((f) => f.name));
  if (!patchable.has(field)) return t("form.readOnly.service");
  if (isOpaqueReference(d, field)) return t("form.readOnly.source");
  return t("form.readOnly.notInPlace");
}
