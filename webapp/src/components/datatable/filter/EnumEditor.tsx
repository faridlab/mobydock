import { MultiSelect, Select } from "@mantine/core";
import { useState } from "react";
import { useOptionWord } from "@/crud/fieldLabels";
import { useT } from "@/lib/i18n";
import { ENUM_OPS, NO_VALUE_OPS } from "./ops";
import { ApplyBar, type EditorProps, NoValueHint, opSelectProps, useOpOptions } from "./shared";

export function EnumEditor({
  enumValues,
  resource,
  field,
  current,
  onApply,
  onClear,
}: EditorProps & { enumValues: string[]; resource?: string; field?: string }) {
  const word = useOptionWord(resource);
  const [op, setOp] = useState(current?.op ?? "in");
  const [values, setValues] = useState<string[]>(current?.value ? current.value.split(",") : []);
  const t = useT();
  const ops = useOpOptions(ENUM_OPS);
  const noValue = NO_VALUE_OPS.has(op);
  const single = op === "eq" || op === "ne";
  const data = enumValues.map((v) => ({ value: v, label: word(field, v) }));
  return (
    <>
      <Select data={ops} value={op} onChange={(v) => setOp(v ?? "in")} {...opSelectProps} />
      {noValue && <NoValueHint />}
      {!noValue && single && (
        <Select
          data={data}
          value={values[0] ?? ""}
          onChange={(v) => setValues(v ? [v] : [])}
          searchable
          clearable
          placeholder={t("table.filter.selectValue")}
          comboboxProps={{ withinPortal: false }}
          data-autofocus
        />
      )}
      {!noValue && !single && (
        <MultiSelect
          data={data}
          value={values}
          onChange={setValues}
          searchable
          clearable
          placeholder={t("table.filter.selectValues")}
          comboboxProps={{ withinPortal: false }}
          data-autofocus
        />
      )}
      <ApplyBar onApply={() => onApply(op, noValue ? "1" : values.join(","))} onClear={onClear} />
    </>
  );
}
