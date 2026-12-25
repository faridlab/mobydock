import { Group, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { currencyInputProps } from "@/lib/currency";
import { formatNumber } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { RHFNumberInput } from "../inputs";

/**
 * A debit and a credit that are only meaningful as a pair.
 *
 * Nine accounting entities carry one, and `Reconciliation` instantiates it FOUR times
 * on a single form (matched, unmatched-book, unmatched-statement, totals) — twelve
 * loose numeric inputs otherwise. `BankTransaction` uses the same shape under bank
 * vocabulary, `deposit` / `withdrawal`, which is what the `labels` slot is for.
 *
 * Slots: `debit` (required), `credit` (required), `count`, `currency`.
 */
export function DebitCredit({ control, bind, disabled }: CrudMoleculeProps) {
  const t = useT();
  const debitName = bind.debit;
  const creditName = bind.credit;
  const [debit, credit, count, currency] = useWatch({
    control,
    name: [debitName ?? "", creditName ?? "", bind.count ?? "", bind.currency ?? ""],
  }) as unknown[];

  if (!debitName || !creditName) return null;

  const props = currencyInputProps(typeof currency === "string" ? currency : undefined);
  const d = typeof debit === "number" ? debit : 0;
  const c = typeof credit === "number" ? credit : 0;
  const difference = d - c;
  // Both sides carrying a value is almost always a data error in double-entry.
  const bothSided = d !== 0 && c !== 0;

  return (
    <div>
      <Group align="flex-start" gap="sm" grow wrap="nowrap">
        <RHFNumberInput
          control={control}
          name={debitName}
          label={bind.debit_label ?? t("inputs.ledger.debit")}
          disabled={disabled}
          {...props}
        />
        <RHFNumberInput
          control={control}
          name={creditName}
          label={bind.credit_label ?? t("inputs.ledger.credit")}
          disabled={disabled}
          {...props}
        />
      </Group>
      {(difference !== 0 || bothSided || typeof count === "number") && (
        <Text size="xs" c={bothSided ? "orange" : difference !== 0 ? "dimmed" : "green"} mt={4}>
          {bothSided
            ? t("inputs.ledger.bothSides")
            : difference === 0
              ? t("inputs.ledger.balanced")
              : t("inputs.ledger.difference", { amount: formatNumber(Math.abs(difference)) })}
          {typeof count === "number" ? ` · ${t("inputs.ledger.entries", { count })}` : ""}
        </Text>
      )}
    </div>
  );
}
