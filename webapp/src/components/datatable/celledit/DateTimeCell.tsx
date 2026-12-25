import { useEffect, useRef } from "react";
import { DateTimeInput } from "@/components/form/DateTimeInput";
import { useCellEditor } from "./CellEditorFrame";

/**
 * date-time: the shared picker, in the store's own zone with its label ("WIB") in the field. What is kept is
 * the instant, as a UTC ISO string, which is what a timestamp field accepts. In a cell the calendar opens at
 * once and closing it saves; in the sheet the choice is held until "Simpan".
 */
export function DateTimeCell() {
  const { draft, setDraft, commit, variant, fieldProps } = useCellEditor();
  const button = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const cell = variant === "cell";

  useEffect(() => {
    // The picker's field is a button that opens the calendar; a cell opened to edit a time opens it too, once
    // (a second click would close it again).
    if (!cell || opened.current) return;
    opened.current = true;
    button.current?.click();
  }, [cell]);

  return (
    <DateTimeInput
      {...fieldProps}
      ref={button}
      value={(draft as string | null | undefined) ?? null}
      onChange={(v) => setDraft(v ?? "")}
      // The calendar closes when a time is confirmed or the person clicks away: either way, that is the choice.
      onDropdownClose={cell ? () => setTimeout(() => commit(), 0) : undefined}
      popoverProps={{ withinPortal: true }}
    />
  );
}
