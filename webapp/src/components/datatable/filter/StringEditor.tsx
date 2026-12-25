import { Select, TextInput } from "@mantine/core";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { LIST_OPS, NO_VALUE_OPS, TEXT_OPS } from "./ops";
import { ApplyBar, type EditorProps, NoValueHint, opSelectProps, useOpOptions } from "./shared";

export function StringEditor({ current, onApply, onClear }: EditorProps) {
  const [op, setOp] = useState(current?.op ?? "contain");
  const [value, setValue] = useState(current?.value ?? "");
  const t = useT();
  const ops = useOpOptions(TEXT_OPS);
  const noValue = NO_VALUE_OPS.has(op);
  const isList = LIST_OPS.has(op);
  return (
    <>
      <Select data={ops} value={op} onChange={(v) => setOp(v ?? "contain")} {...opSelectProps} />
      {noValue ? (
        <NoValueHint />
      ) : (
        <TextInput
          placeholder={isList ? t("table.filter.listHint") : t("table.filter.valueHint")}
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && onApply(op, value)}
          data-autofocus
        />
      )}
      <ApplyBar onApply={() => onApply(op, noValue ? "1" : value)} onClear={onClear} />
    </>
  );
}
