import { NumberInput } from "@mantine/core";
import { useCellEditor } from "./CellEditorFrame";
import type { CellEditorProps } from "./types";

/** number: a plain number; the schema's own bound, when it states one, caps it. */
export function NumberCell({ meta }: CellEditorProps) {
  const { draft, setDraft, fieldProps } = useCellEditor();
  return (
    <NumberInput
      {...fieldProps}
      value={(draft as number | string | null | undefined) ?? ""}
      onChange={setDraft}
      max={meta?.max}
      hideControls
      inputMode="decimal"
    />
  );
}
