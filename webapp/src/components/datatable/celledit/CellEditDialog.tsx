import { Alert, Button, Group, Modal, Stack } from "@mantine/core";
import { type ComponentType, useState } from "react";
import { useForm } from "react-hook-form";
import { useFieldLabel } from "@/crud/fieldLabels";
import { renderField } from "@/crud/fieldRegistry";
import { resolveInputToken } from "@/crud/inputTokens";
import type {
  AnyResourceDescriptor,
  CellEditor,
  CrudFieldInputProps,
  CustomCellEditorProps,
  FieldMeta,
  RelationConfig,
} from "@/crud/types";
import { useT } from "@/lib/i18n";

/**
 * The editor for a field no cell is big enough to hold — json, an image, a note,
 * anything a resource routes here with `editors: { field: { mode: "dialog" } }`.
 *
 * It is a one-field form, not a second form engine: the input comes from the same
 * resolution the record's own form uses (pinned token → field-name/kind switch via
 * `renderField`), so a field looks and validates the same wherever it is edited.
 * Saving commits through the caller's `commit` — the same single-field PATCH the
 * in-row editors use — so there is one write path for direct editing.
 */
export interface CellEditDialogProps {
  descriptor: AnyResourceDescriptor;
  field: string;
  meta: FieldMeta;
  value: unknown;
  /** the whole row, handed to a custom editor that needs its siblings. */
  row: Record<string, unknown>;
  editor?: CellEditor;
  relation?: RelationConfig;
  saving: boolean;
  /** What the last save was refused for, shown in the dialog; null when nothing is wrong. */
  error?: string | null;
  commit: (next: unknown) => void;
  cancel: () => void;
}

export function CellEditDialog({
  descriptor,
  field,
  meta,
  value,
  row,
  editor,
  relation,
  saving,
  error = null,
  commit,
  cancel,
}: CellEditDialogProps) {
  const t = useT();
  const label = useFieldLabel(descriptor)(field);
  const { control, getValues } = useForm({ defaultValues: { [field]: value ?? null } });

  const Custom = editor?.component as ComponentType<CustomCellEditorProps> | undefined;
  const [draft, setDraft] = useState<unknown>(value);

  const props: CrudFieldInputProps = {
    control,
    name: field,
    label,
    meta,
    disabled: saving,
    relation,
  };
  const Pinned = resolveInputToken(editor?.input);

  return (
    <Modal
      opened
      onClose={cancel}
      title={t("table.cell.editTitle", { label })}
      size="lg"
      // The cell lives inside a clickable row; without this every click in the
      // dialog would also reach the row underneath and change the selection.
      onClick={(e) => e.stopPropagation()}
    >
      {Custom ? (
        <Custom
          value={value}
          draft={draft}
          setDraft={setDraft}
          commit={(next) => commit(next === undefined ? draft : next)}
          cancel={cancel}
          error={error}
          pending={saving}
          field={field}
          meta={meta}
          row={row}
          descriptor={descriptor}
          disabled={saving}
        />
      ) : (
        <Stack gap="md">
          {error ? (
            <Alert color="red" variant="light" role="alert">
              {error}
            </Alert>
          ) : null}
          {Pinned ? <Pinned {...props} /> : renderField(props)}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={cancel} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => commit(getValues(field))} loading={saving}>
              {t("common.save")}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
