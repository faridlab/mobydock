import { Button, Group, Text } from "@mantine/core";
import type { ColumnFilterValue } from "@/crud/types";
import { useT } from "@/lib/i18n";
import type { FilterOp } from "./ops";

/** Props every per-kind filter editor receives. `onApply(op, value)` writes the
 *  `{ op, value }` into the column's TanStack filter state (the page maps it to
 *  the `field[op]=value` wire syntax); `onClear` removes the filter. */
export interface EditorProps {
  current?: ColumnFilterValue;
  onApply: (op: string, value: string) => void;
  onClear: () => void;
}

/** A condition picker's options in the reader's language. */
export function useOpOptions(ops: FilterOp[]): { value: string; label: string }[] {
  const t = useT();
  return ops.map((o) => ({ value: o.value, label: t(o.label) }));
}

export function NoValueHint() {
  const t = useT();
  return (
    <Text size="xs" c="dimmed">
      {t("table.filter.noValue")}
    </Text>
  );
}

export function ApplyBar({ onApply, onClear }: { onApply: () => void; onClear: () => void }) {
  const t = useT();
  return (
    <Group justify="flex-end" gap="xs">
      <Button size="xs" variant="subtle" color="gray" onClick={onClear}>
        {t("common.clear")}
      </Button>
      <Button size="xs" onClick={onApply}>
        {t("common.apply")}
      </Button>
    </Group>
  );
}

// withinPortal:false so the dropdown renders inside the host Menu — a portaled
// dropdown would read as an outside-click and tear the Menu down.
export const opSelectProps = {
  allowDeselect: false,
  comboboxProps: { withinPortal: false },
} as const;
