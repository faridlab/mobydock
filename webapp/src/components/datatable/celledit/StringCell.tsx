import { TextInput } from "@mantine/core";
import { useCellEditor } from "./CellEditorFrame";

/** string (and any plain typed kind): what is typed is the draft; the frame saves it. */
export function StringCell() {
  const { draft, setDraft, fieldProps } = useCellEditor();
  return (
    <TextInput
      {...fieldProps}
      value={(draft as string | null | undefined) ?? ""}
      onChange={(e) => setDraft(e.currentTarget.value)}
    />
  );
}
