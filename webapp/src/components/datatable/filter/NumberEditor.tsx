import { Group, NumberInput, Select, TextInput } from "@mantine/core";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { LIST_OPS, NO_VALUE_OPS, NUMBER_OPS, RANGE_OPS } from "./ops";
import { ApplyBar, type EditorProps, NoValueHint, opSelectProps, useOpOptions } from "./shared";

export function NumberEditor({ current, onApply, onClear }: EditorProps) {
  const initial = current?.value?.split(",") ?? [];
  const [op, setOp] = useState(current?.op ?? "eq");
  const [a, setA] = useState<string | number>(initial[0] ?? "");
  const [b, setB] = useState<string | number>(initial[1] ?? "");
  const [list, setList] = useState(LIST_OPS.has(current?.op ?? "") ? (current?.value ?? "") : "");
  const t = useT();
  const ops = useOpOptions(NUMBER_OPS);
  const noValue = NO_VALUE_OPS.has(op);
  const isRange = RANGE_OPS.has(op);
  const isList = LIST_OPS.has(op);

  const submit = () => {
    if (noValue) return onApply(op, "1");
    if (isList) return onApply(op, list);
    if (isRange) return onApply(op, a === "" ? "" : `${a},${b}`);
    return onApply(op, a === "" ? "" : String(a));
  };

  return (
    <>
      <Select data={ops} value={op} onChange={(v) => setOp(v ?? "eq")} {...opSelectProps} />
      {noValue && <NoValueHint />}
      {!noValue && isList && (
        <TextInput
          placeholder="1, 2, 3"
          value={list}
          onChange={(e) => setList(e.currentTarget.value)}
          data-autofocus
        />
      )}
      {!noValue && !isList && (
        <Group gap="xs" grow wrap="nowrap">
          <NumberInput
            value={a}
            onChange={setA}
            placeholder={isRange ? t("table.filter.min") : t("table.filter.value")}
            data-autofocus
          />
          {isRange && <NumberInput value={b} onChange={setB} placeholder={t("table.filter.max")} />}
        </Group>
      )}
      <ApplyBar onApply={submit} onClear={onClear} />
    </>
  );
}
