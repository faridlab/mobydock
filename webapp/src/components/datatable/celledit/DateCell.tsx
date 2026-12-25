import { DatePickerInput } from "@mantine/dates";
import { useCellEditor } from "./CellEditorFrame";

/** date: picking a day saves it (YYYY-MM-DD) in a cell; in the sheet it is held until "Simpan". */
export function DateCell() {
  const { draft, pick, fieldProps } = useCellEditor();
  return (
    <DatePickerInput
      {...fieldProps}
      value={(draft as string) || null}
      onChange={(v) => pick(v ?? "")}
      clearable
      valueFormat="DD MMM YYYY"
      popoverProps={{ withinPortal: true }}
    />
  );
}
