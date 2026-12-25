import { Select } from "@mantine/core";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { BOOLEAN_OPS, NO_VALUE_OPS } from "./ops";
import { ApplyBar, type EditorProps, NoValueHint, opSelectProps, useOpOptions } from "./shared";

export function BooleanEditor({ current, onApply, onClear }: EditorProps) {
  const [op, setOp] = useState(current?.op ?? "eq");
  const [value, setValue] = useState(current?.value ?? "");
  const t = useT();
  const ops = useOpOptions(BOOLEAN_OPS);
  const noValue = NO_VALUE_OPS.has(op);
  return (
    <>
      <Select data={ops} value={op} onChange={(v) => setOp(v ?? "eq")} {...opSelectProps} />
      {noValue ? (
        <NoValueHint />
      ) : (
        <Select
          data={[
            { value: "true", label: t("table.filter.active") },
            { value: "false", label: t("table.filter.inactive") },
          ]}
          value={value}
          onChange={(v) => setValue(v ?? "")}
          clearable
          placeholder={t("table.filter.select")}
          comboboxProps={{ withinPortal: false }}
          data-autofocus
        />
      )}
      <ApplyBar onApply={() => onApply(op, noValue ? "1" : value)} onClear={onClear} />
    </>
  );
}
