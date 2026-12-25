import { Select } from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { DATE_OPS, NO_VALUE_OPS, RANGE_OPS } from "./ops";
import { ApplyBar, type EditorProps, NoValueHint, opSelectProps, useOpOptions } from "./shared";

export function DateEditor({ current, onApply, onClear }: EditorProps) {
  // Mantine v8+ date pickers use string values ('YYYY-MM-DD') — exactly the wire format.
  const initial = current?.value?.split(",") ?? [];
  const [op, setOp] = useState(current?.op ?? "eq");
  const [single, setSingle] = useState<string | null>(initial[0] ?? null);
  const [range, setRange] = useState<[string | null, string | null]>([
    initial[0] ?? null,
    initial[1] ?? null,
  ]);
  const t = useT();
  const ops = useOpOptions(DATE_OPS);
  const noValue = NO_VALUE_OPS.has(op);
  const isRange = RANGE_OPS.has(op);

  const submit = () => {
    if (noValue) return onApply(op, "1");
    if (isRange) {
      const [from, to] = range;
      return onApply(op, from && to ? `${from},${to}` : "");
    }
    return onApply(op, single ?? "");
  };

  return (
    <>
      <Select data={ops} value={op} onChange={(v) => setOp(v ?? "eq")} {...opSelectProps} />
      {noValue && <NoValueHint />}
      {!noValue &&
        (isRange ? (
          <DatePickerInput
            type="range"
            value={range}
            onChange={setRange}
            placeholder={t("table.filter.pickRange")}
            clearable
            valueFormat="DD MMM YYYY"
            popoverProps={{ withinPortal: false }}
            data-autofocus
          />
        ) : (
          <DatePickerInput
            value={single}
            onChange={setSingle}
            placeholder={t("table.filter.pickDate")}
            clearable
            valueFormat="DD MMM YYYY"
            popoverProps={{ withinPortal: false }}
            data-autofocus
          />
        ))}
      <ApplyBar onApply={submit} onClear={onClear} />
    </>
  );
}
