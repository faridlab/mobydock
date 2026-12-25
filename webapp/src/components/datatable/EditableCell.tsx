import { Box, Switch } from "@mantine/core";
import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { YesNo } from "@/components/primitives";
import { coerce } from "@/crud/coerce";
import { fieldLabel } from "@/crud/fieldLabels";
import type {
  AnyResourceDescriptor,
  CellEditor,
  CustomCellEditorProps,
  FieldKind,
  FieldMeta,
} from "@/crud/types";
import { useFieldCommit } from "@/crud/useFieldCommit";
import { isMoneyField } from "@/lib/currency";
import { useT } from "@/lib/i18n";
import { useIsOnline } from "@/lib/offline/useIsOnline";
import { type PercentScale, percentScaleOf } from "@/lib/percent";
import { CellEditDialog } from "./celledit/CellEditDialog";
import {
  type CellEditorApi,
  CellEditorFrame,
  OPEN_CELL_EVENT,
  openNeighbourCell,
} from "./celledit/CellEditorFrame";
import { CurrencyCell } from "./celledit/CurrencyCell";
import s from "./celledit/cellEditor.module.css";
import { DateCell } from "./celledit/DateCell";
import { DateTimeCell } from "./celledit/DateTimeCell";
import { EnumCell } from "./celledit/EnumCell";
import { NumberCell } from "./celledit/NumberCell";
import { PercentCell } from "./celledit/PercentCell";
import { RelationCell } from "./celledit/RelationCell";
import { StringCell } from "./celledit/StringCell";
import { CellSurface } from "./celledit/surface";
import { TextCell } from "./celledit/TextCell";
import { type CellEditorProps, EDITOR_MIN_WIDTH } from "./celledit/types";
import { sameValue, validateField } from "./celledit/validate";

export { CellSurface };

/**
 * A LIST CELL THAT EDITS IN PLACE.
 *
 * It shows the read-only `presenter` until it is opened: a click, or Enter or F2 while it has keyboard focus
 * (every editable cell is a focusable button). Opening swaps in the editor for the field's kind inside a
 * `CellEditorFrame`, which owns the keyboard (Enter saves, Escape puts back, Tab saves and opens the next
 * editable cell), the blur rule (leaving saves, whatever the kind) and the error under the field.
 *
 * Saving goes through `useFieldCommit`, the same as the record page: the new value shows at once, the field is
 * PATCHed, and the toast offers Undo; a refusal puts the value back and reopens the editor with the service's
 * word on the field. A yes/no field is a switch that saves when flipped, with the same Undo.
 *
 * On a phone (`CellSurface` "phone") nothing edits inside the row but a yes/no switch, which is one tap there
 * too: every other cell is its presenter, and the row's "Ubah" opens the edit sheet instead.
 *
 * Which fields get here, in which mode, and with which custom editor is decided by `src/crud/editability.ts`
 * and passed in; this component only renders it. The PATCH body is snake_case (`{ [field]: value }`).
 */
export interface EditableCellProps {
  descriptor: AnyResourceDescriptor;
  /** snake_case field to PATCH (scalar field, or a relation's FK). */
  field: string;
  kind: FieldKind;
  /** the row's id, used as the PATCH target. */
  rowId: string;
  /** current value, used to seed the editor and to skip no-op commits. */
  value: unknown;
  /** read-only view shown when not editing (e.g. defaultCell or a relation label). */
  presenter: ReactNode;
  enumValues?: string[];
  relation?: { resource: string; labelField: string };
  /** in-row editor, or a modal over the row (default: decided by kind). */
  mode?: "inline" | "dialog";
  /** the resource's per-field editing override (custom component / pinned input). */
  editor?: CellEditor;
  /** schema metadata for the field, needed by the dialog's form input. */
  meta?: FieldMeta;
  /** the whole row, handed to a custom editor that reads sibling fields, and the "before" of an Undo. */
  row?: Record<string, unknown>;
}

/** How a number field is edited: as money, as a percent, or as a plain number. */
export function numberEditorOf(
  field: string,
  editor?: CellEditor,
): "money" | PercentScale | "plain" {
  if (editor?.percent) return editor.percent;
  const scale = percentScaleOf(field);
  if (scale) return scale;
  return isMoneyField(field) ? "money" : "plain";
}

/** The editor input for a kind, and the narrowest it may be. */
export function editorFor(
  kind: FieldKind,
  field: string,
  meta: FieldMeta | undefined,
  editor: CellEditor | undefined,
): { Input: ComponentType<CellEditorProps>; minWidth?: number; percent?: PercentScale } {
  switch (kind) {
    case "enum":
      return { Input: EnumCell, minWidth: EDITOR_MIN_WIDTH.select };
    case "relation":
      return { Input: RelationCell, minWidth: EDITOR_MIN_WIDTH.select };
    case "date":
      return meta?.dateOnly === false
        ? { Input: DateTimeCell, minWidth: EDITOR_MIN_WIDTH.dateTime }
        : { Input: DateCell, minWidth: EDITOR_MIN_WIDTH.date };
    case "number": {
      const as = numberEditorOf(field, editor);
      if (as === "money") return { Input: CurrencyCell, minWidth: EDITOR_MIN_WIDTH.money };
      if (as === "plain") return { Input: NumberCell, minWidth: EDITOR_MIN_WIDTH.number };
      return { Input: PercentCell, minWidth: EDITOR_MIN_WIDTH.number, percent: as };
    }
    case "text":
      return { Input: TextCell, minWidth: EDITOR_MIN_WIDTH.text };
    default:
      return { Input: StringCell };
  }
}

/** The stored value, the way a draft of this kind is compared and sent. */
const coerced = (kind: FieldKind, v: unknown, meta?: FieldMeta) => coerce(kind, v, meta?.decimal);

export function EditableCell(props: EditableCellProps) {
  const surface = useContext(CellSurface);
  // A yes/no switch flips in place on a phone row as on a wide one: it is the row's control, kept in reach.
  if (props.kind === "boolean" && !props.editor && (props.mode ?? "inline") === "inline")
    return <BooleanSwitchCell {...props} />;
  // Any other cell a phone row shows; its "Ubah" sheet is where it edits.
  if (surface === "phone") {
    if (props.kind === "boolean" && !props.editor) return <YesNo value={Boolean(props.value)} />;
    return props.presenter;
  }
  return <InPlaceCell {...props} />;
}

/**
 * Yes/no: a switch that saves when flipped, shown at once, with Undo in the toast. A refusal flips it back and
 * says why beside it. Space flips it; Tab reaches it like any other editable cell.
 */
function BooleanSwitchCell({ descriptor, field, rowId, value, row }: EditableCellProps) {
  const t = useT();
  const isOnline = useIsOnline();
  const commitField = useFieldCommit(descriptor);
  const root = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const label = fieldLabel(descriptor, field);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const focus = () => el.querySelector("input")?.focus();
    el.addEventListener(OPEN_CELL_EVENT, focus);
    return () => el.removeEventListener(OPEN_CELL_EVENT, focus);
  }, []);

  const flip = (next: boolean) => {
    setError(null);
    void commitField({
      id: rowId,
      row: row ?? { [field]: value },
      changes: { [field]: next },
    }).then((out) => {
      if (!out.ok) setError(out.fieldErrors[field] ?? out.message);
    });
  };

  return (
    <Box
      ref={root}
      className={s.switch}
      data-editable-cell
      data-cell-editor
      onClick={(e) => e.stopPropagation()}
      title={isOnline ? undefined : t("table.cell.offline")}
    >
      <Switch
        size="sm"
        checked={Boolean(value)}
        disabled={!isOnline}
        aria-label={label}
        error={error ?? undefined}
        onChange={(e) => flip(e.currentTarget.checked)}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          e.preventDefault();
          e.stopPropagation();
          openNeighbourCell(root.current, e.shiftKey ? -1 : 1);
        }}
      />
    </Box>
  );
}

function InPlaceCell({
  descriptor,
  field,
  kind,
  rowId,
  value,
  presenter,
  enumValues,
  relation,
  mode = "inline",
  editor,
  meta,
  row,
}: EditableCellProps) {
  const t = useT();
  const isOnline = useIsOnline();
  const commitField = useFieldCommit(descriptor);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraftState] = useState<unknown>(value);
  // Read by `commit`, which a picker may call before the render that would carry its new draft.
  const draftRef = useRef<unknown>(value);
  const editingRef = useRef(false);
  // Closed from the keyboard (Enter, Escape): focus goes back to the cell, so the next key still edits.
  const refocus = useRef(false);
  const label = fieldLabel(descriptor, field);

  const setDraft = useCallback((next: unknown) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const open = useCallback(
    (seed: unknown = value, why: string | null = null) => {
      if (!isOnline) return;
      setDraft(seed);
      setError(why);
      editingRef.current = true;
      setEditing(true);
    },
    [isOnline, setDraft, value],
  );

  const close = useCallback((keyboard: boolean) => {
    editingRef.current = false;
    refocus.current = keyboard;
    setEditing(false);
  }, []);

  // Going offline mid-edit cancels the edit (drops the draft): an editor left open would come back on
  // reconnect with a half-typed value its blur would save.
  useEffect(() => {
    if (!isOnline && editingRef.current) close(false);
  }, [isOnline, close]);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      opener.current?.focus();
    }
  }, [editing]);

  // Tab from the cell before this one opens this one.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onOpen = () => {
      opener.current?.focus();
      open();
    };
    el.addEventListener(OPEN_CELL_EVENT, onOpen);
    return () => el.removeEventListener(OPEN_CELL_EVENT, onOpen);
  }, [open]);

  const commit = (next: unknown = draftRef.current, then?: { move?: 1 | -1 }) => {
    if (!editingRef.current) return;
    const typed = coerced(kind, next, meta);
    const move = () => {
      if (then?.move) openNeighbourCell(root.current, then.move);
    };
    if (sameValue(coerced(kind, value, meta), typed)) {
      close(!then?.move);
      move();
      return;
    }
    const invalid = validateField(descriptor.schema.update, field, typed);
    if (invalid) {
      // Kept open on the value typed, with the reason on the field, until it is fixed or put back.
      setError(invalid);
      return;
    }
    // Shown at once: the cache carries the new value before the request leaves, so the cell closes on it.
    close(!then?.move);
    move();
    void commitField({
      id: rowId,
      row: row ?? { [field]: value },
      changes: { [field]: typed },
    }).then((out) => {
      // Refused: the value is back as it was; the editor reopens on what was typed, with the reason.
      if (!out.ok) open(next, out.fieldErrors[field] ?? out.message);
    });
  };

  const cancel = () => {
    setError(null);
    close(true);
  };

  if (!editing || !isOnline) {
    return (
      <Box ref={root} data-editable-cell style={{ display: "inline-block", maxWidth: "100%" }}>
        <Box
          ref={opener}
          // The dashed "this edits" rule shows on row hover only (tokens.css).
          className={`${s.opener}${isOnline ? " bb-editable" : ""}`}
          role="button"
          tabIndex={0}
          data-readonly={isOnline ? undefined : true}
          aria-label={t("table.cell.editField", { field: label })}
          title={isOnline ? t("table.cell.clickToEdit") : t("table.cell.offline")}
          onClick={(e) => {
            // Editing the cell is not opening the row it sits in.
            e.stopPropagation();
            open();
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "F2") return;
            e.preventDefault();
            e.stopPropagation();
            open();
          }}
        >
          {presenter}
        </Box>
      </Box>
    );
  }

  // Anything too big for a cell — json, a picture to upload, or whatever a resource routed here — is edited in
  // a dialog over the row, through the same save.
  if (mode === "dialog") {
    return (
      <Box
        ref={root}
        data-editable-cell
        data-cell-editor
        onClick={(e) => e.stopPropagation()}
        style={{ display: "inline-block" }}
      >
        {presenter}
        <CellEditDialog
          descriptor={descriptor}
          field={field}
          meta={meta ?? { name: field, kind, required: false, enumValues }}
          value={value}
          row={row ?? {}}
          editor={editor}
          relation={relation}
          saving={false}
          error={error}
          commit={(next) => commit(next)}
          cancel={cancel}
        />
      </Box>
    );
  }

  const api: CellEditorApi = {
    value,
    draft,
    setDraft: (next) => {
      setDraft(next);
      if (error) setError(null);
    },
    commit,
    pick: (next) => commit(next),
    cancel,
    error,
    pending: false,
    variant: "cell",
    field,
    label,
    multiline: kind === "text",
  };

  // A custom in-row editor sits in the same frame, so it gets the keyboard, blur, click guard and error
  // display for free; it reports back through the same commit and cancel.
  const Custom = editor?.component as ComponentType<CustomCellEditorProps> | undefined;
  const fieldMeta = meta ?? { name: field, kind, required: false, enumValues };
  if (Custom) {
    return (
      <Box ref={root} data-editable-cell>
        <CellEditorFrame api={api} presenter={presenter}>
          <Custom
            value={value}
            draft={draft}
            setDraft={api.setDraft}
            commit={commit}
            cancel={cancel}
            error={error}
            pending={false}
            field={field}
            meta={fieldMeta}
            row={row ?? {}}
            descriptor={descriptor}
            disabled={false}
          />
        </CellEditorFrame>
      </Box>
    );
  }

  const { Input, minWidth, percent } = editorFor(kind, field, meta, editor);
  return (
    <Box ref={root} data-editable-cell>
      <CellEditorFrame api={api} presenter={presenter} minWidth={minWidth}>
        <Input
          field={field}
          resource={descriptor.name}
          meta={fieldMeta}
          enumValues={enumValues}
          relation={relation}
          row={row}
          percent={percent}
        />
      </CellEditorFrame>
    </Box>
  );
}
