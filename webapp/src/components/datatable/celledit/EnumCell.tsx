import { Select } from "@mantine/core";
import { useOptionWord } from "@/crud/fieldLabels";
import { useCellEditor } from "./CellEditorFrame";
import type { CellEditorProps } from "./types";

/** enum: choosing a value saves it in a cell. A required field offers no "clear". */
export function EnumCell({ enumValues, resource, field, meta }: CellEditorProps) {
  const word = useOptionWord(resource);
  const { draft, pick, variant, fieldProps } = useCellEditor();
  return (
    <Select
      {...fieldProps}
      data={(enumValues ?? []).map((v) => ({ value: v, label: word(field, v) }))}
      value={(draft as string) || null}
      onChange={(v) => pick(v ?? "")}
      searchable
      clearable={!meta?.required}
      allowDeselect={!meta?.required}
      defaultDropdownOpened={variant === "cell"}
      comboboxProps={{ withinPortal: true }}
    />
  );
}
