import { Textarea } from "@mantine/core";
import { useCellEditor } from "./CellEditorFrame";

/** text (long string): Enter writes a new line, Ctrl/Cmd+Enter saves (the frame's `multiline`). */
export function TextCell() {
  const { draft, setDraft, fieldProps } = useCellEditor();
  return (
    <Textarea
      {...fieldProps}
      value={(draft as string | null | undefined) ?? ""}
      onChange={(e) => setDraft(e.currentTarget.value)}
      autosize
      minRows={fieldProps.size === "md" ? 3 : 1}
      maxRows={8}
    />
  );
}
