import { Alert, Button, Group, SimpleGrid, Stack, Switch, Text } from "@mantine/core";
import { type ComponentType, useMemo, useState } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { useToast } from "@/components/toastStore";
import { coerce } from "@/crud/coerce";
import { fieldLabel } from "@/crud/fieldLabels";
import type {
  AnyResourceDescriptor,
  CellEditor,
  FieldKind,
  FieldMeta,
  NestedChild,
  NestedColumn,
} from "@/crud/types";
import { useFieldCommit } from "@/crud/useFieldCommit";
import { useT } from "@/lib/i18n";
import { type CellEditorApi, CellEditorFrame } from "./celledit/CellEditorFrame";
import type { CellEditorProps } from "./celledit/types";
import { sameValue, validateField } from "./celledit/validate";
import { editorFor } from "./EditableCell";
import { asNumber, NestedValueInput, useNestedSave } from "./NestedEditableCell";

/**
 * THE PHONE'S EDIT SHEET: what a list row's "Ubah" opens under 640px, where nothing edits inside the row.
 *
 * It lists the row's editable fields, and the editable values of its children (each variant's price and
 * stock), as labelled 44px fields in a bottom sheet, built from the same editors as the cells. Nothing is saved
 * until "Simpan": then the row's changed fields go in one save (`useFieldCommit`, with Undo in the toast), and
 * each changed child value through its own call, with one Undo for all of them. A refusal keeps the sheet open
 * with the reason under the field it belongs to.
 */

/** One of the row's fields offered in the sheet. */
export interface SheetField {
  field: string;
  kind: FieldKind;
  meta?: FieldMeta;
  enumValues?: string[];
  relation?: { resource: string; labelField: string };
  editor?: CellEditor;
}

/** The row's children and the columns of theirs that edit (`NestedColumn.edit`). */
export interface SheetChildren {
  children: readonly NestedChild[];
  columns: readonly NestedColumn[];
  key: (child: NestedChild) => string;
  title: (child: NestedChild) => string;
}

export interface CellEditSheetProps {
  descriptor: AnyResourceDescriptor;
  /** The row being changed; null keeps the sheet closed. */
  row: Record<string, unknown> | null;
  rowId: string;
  /** The row's name, for the sheet's title. */
  name: string;
  fields: readonly SheetField[];
  nested?: SheetChildren;
  onClose: () => void;
}

const fieldKey = (field: string) => `f:${field}`;
const childKey = (child: string, column: string) => `n:${child}:${column}`;

export function CellEditSheet(props: CellEditSheetProps) {
  const t = useT();
  return (
    <BottomSheet
      opened={props.row !== null}
      onClose={props.onClose}
      title={t("table.sheet.title", { name: props.name })}
    >
      {/* Mounted per row, so a second row opens on its own values. */}
      {props.row ? <SheetBody key={props.rowId} {...props} row={props.row} /> : null}
    </BottomSheet>
  );
}

function SheetBody({
  descriptor,
  row,
  rowId,
  fields,
  nested,
  onClose,
}: CellEditSheetProps & { row: Record<string, unknown> }) {
  const t = useT();
  const toast = useToast();
  const commitFields = useFieldCommit(descriptor);
  const saveNested = useNestedSave(descriptor);
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const childEdits = useMemo(
    () =>
      (nested?.children ?? []).flatMap((child) =>
        (nested?.columns ?? []).flatMap((column) => {
          const spec = column.edit;
          if (!spec || spec.value(child) === undefined || spec.locked?.(child)) return [];
          return [{ child, column, spec, key: childKey(nested?.key(child) ?? "", column.id) }];
        }),
      ),
    [nested],
  );

  const draftOf = (key: string, value: unknown) => (key in drafts ? drafts[key] : value);
  const setDraft = (key: string, next: unknown) => {
    setDrafts((d) => ({ ...d, [key]: next }));
    setErrors(({ [key]: _gone, ...rest }) => rest);
  };

  const save = async () => {
    const problems: Record<string, string> = {};
    const changes: Record<string, unknown> = {};
    for (const f of fields) {
      const key = fieldKey(f.field);
      if (!(key in drafts)) continue;
      const typed = coerce(f.kind, drafts[key], f.meta?.decimal);
      if (sameValue(coerce(f.kind, row[f.field], f.meta?.decimal), typed)) continue;
      const invalid = validateField(descriptor.schema.update, f.field, typed);
      if (invalid) problems[key] = invalid;
      else changes[f.field] = typed;
    }
    const childChanges = childEdits.flatMap((e) => {
      if (!(e.key in drafts)) return [];
      const before = e.spec.value(e.child) as number;
      const next = asNumber(drafts[e.key]);
      if (!Number.isFinite(next) || next < (e.spec.min ?? 0)) {
        problems[e.key] = t("table.cell.invalid");
        return [];
      }
      return next === before ? [] : [{ ...e, next, before }];
    });
    setErrors(problems);
    setGeneral(null);
    if (Object.keys(problems).length) return;
    if (!Object.keys(changes).length && !childChanges.length) {
      onClose();
      return;
    }

    setSaving(true);
    const refused: Record<string, string> = {};
    if (Object.keys(changes).length) {
      const out = await commitFields({ id: rowId, row, changes });
      if (!out.ok) {
        let placed = false;
        for (const f of Object.keys(changes)) {
          if (out.fieldErrors[f]) {
            refused[fieldKey(f)] = out.fieldErrors[f];
            placed = true;
          }
        }
        if (!placed) setGeneral(out.message);
      }
    }
    const done: typeof childChanges = [];
    for (const c of childChanges) {
      const why = await saveNested(
        c.spec,
        { child: c.child, row, next: c.next, before: c.before },
        { field: c.column.header, name: nested?.title(c.child) ?? "" },
        { quiet: true },
      );
      if (why === null) done.push(c);
      else refused[c.key] = why;
    }
    if (done.length) {
      // One Undo puts every child value this sheet changed back.
      toast(t("table.sheet.saved", { count: done.length }), {
        label: t("actions.undo"),
        run: () => {
          for (const c of done)
            void saveNested(
              c.spec,
              { child: c.child, row, next: c.before, before: c.next },
              { field: c.column.header, name: nested?.title(c.child) ?? "" },
              { quiet: true },
            );
        },
      });
    }
    setSaving(false);
    if (Object.keys(refused).length) {
      setErrors(refused);
      setGeneral((g) => g ?? t("table.sheet.failed"));
      return;
    }
    onClose();
  };

  const apiFor = (key: string, value: unknown, field: string, label: string): CellEditorApi => ({
    value,
    draft: draftOf(key, value),
    setDraft: (next) => setDraft(key, next),
    // In the sheet a commit with a value only holds it; Enter (a commit with none) saves the sheet.
    commit: (next) => (next === undefined ? void save() : setDraft(key, next)),
    pick: (next) => setDraft(key, next),
    cancel: () => setDraft(key, value),
    error: errors[key] ?? null,
    pending: saving,
    variant: "sheet",
    field,
    label,
  });

  return (
    <Stack gap={16} data-cell-sheet>
      {general ? (
        <Alert color="red" variant="light" role="alert">
          {general}
        </Alert>
      ) : null}
      {fields.map((f) => {
        const key = fieldKey(f.field);
        const label = fieldLabel(descriptor, f.field);
        if (f.kind === "boolean") {
          return (
            <Switch
              key={key}
              size="lg"
              label={label}
              checked={Boolean(draftOf(key, row[f.field]))}
              disabled={saving}
              error={errors[key]}
              onChange={(e) => setDraft(key, e.currentTarget.checked)}
              styles={{ body: { minHeight: 44, alignItems: "center" } }}
            />
          );
        }
        const { Input, percent } = editorFor(f.kind, f.field, f.meta, f.editor);
        const Editor = Input as ComponentType<CellEditorProps>;
        return (
          <CellEditorFrame key={key} api={apiFor(key, row[f.field], f.field, label)}>
            <Editor
              field={f.field}
              resource={descriptor.name}
              meta={f.meta}
              enumValues={f.enumValues}
              relation={f.relation}
              row={row}
              percent={percent}
            />
          </CellEditorFrame>
        );
      })}
      {nested && childEdits.length
        ? (nested.children ?? []).map((child) => {
            const edits = childEdits.filter((e) => e.child === child);
            if (!edits.length) return null;
            return (
              <Stack key={nested.key(child)} gap={8} data-sheet-child>
                <Text fz={13.5} fw={600}>
                  {nested.title(child)}
                </Text>
                <SimpleGrid cols={2} spacing={12}>
                  {edits.map((e) => (
                    <CellEditorFrame
                      key={e.key}
                      api={apiFor(e.key, e.spec.value(child), e.column.id, e.column.header)}
                    >
                      <NestedValueInput kind={e.spec.kind} min={e.spec.min} />
                    </CellEditorFrame>
                  ))}
                </SimpleGrid>
              </Stack>
            );
          })
        : null}
      <Group justify="flex-end" gap="sm" mt={4}>
        <Button variant="default" radius="xl" h={44} onClick={onClose} disabled={saving}>
          {t("table.sheet.cancel")}
        </Button>
        <Button radius="xl" h={44} onClick={() => void save()} loading={saving}>
          {t("table.sheet.save")}
        </Button>
      </Group>
    </Stack>
  );
}
