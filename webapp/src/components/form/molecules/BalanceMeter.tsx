import { Group, Progress, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";

/**
 * Consumption against an allowance.
 *
 * Four entities, in three different units: `TimeoffBalance` (allocated vs used, days),
 * `PaymentEntry` (paid vs allocated, money), `PaymentSchedule` (amount vs paid),
 * `JobRequisition` (headcount vs filled, people). The unit is therefore a parameter
 * and the component never assumes currency.
 *
 * The remainder is the number a user acts on — an unallocated payment, an unfilled
 * requisition — so it is shown, not left to be worked out.
 *
 * Slots: `total` (required), `consumed` (required), `remaining`, `unit`.
 */
export function BalanceMeter({ control, bind }: CrudMoleculeProps) {
  const tr = useT();
  const [total, consumed, remaining] = useWatch({
    control,
    name: [bind.total ?? "", bind.consumed ?? "", bind.remaining ?? ""],
  }) as unknown[];

  const t = typeof total === "number" ? total : undefined;
  const c = typeof consumed === "number" ? consumed : undefined;
  if (t === undefined || c === undefined) return null;
  // A stored remainder wins: it is what the backend believes, and a mismatch with
  // total − consumed is itself worth seeing rather than hiding behind a recalculation.
  const left = typeof remaining === "number" ? remaining : t - c;
  const unit = bind.unit ? ` ${bind.unit}` : "";
  const pct = t > 0 ? Math.max(0, Math.min(100, (c / t) * 100)) : 0;

  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <Progress value={pct} size="sm" style={{ flex: 1 }} color={left < 0 ? "red" : "blue"} />
        <Text size="xs" c="dimmed" w={92} ta="right">
          {formatNumber(c)} / {formatNumber(t)}
          {unit}
        </Text>
      </Group>
      <Text size="xs" c={left < 0 ? "red" : "dimmed"}>
        {left < 0
          ? tr("inputs.balance.over", { amount: `${formatNumber(Math.abs(left))}${unit}` })
          : tr("inputs.balance.remaining", { amount: `${formatNumber(left)}${unit}` })}
      </Text>
    </Stack>
  );
}
