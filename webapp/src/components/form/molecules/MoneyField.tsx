import { Group, NumberInput, Text, TextInput } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { fieldLabel } from "@/crud/fieldLabels";
import type { CrudMoleculeProps } from "@/crud/types";
import { CURRENCY } from "@/lib/config";
import { currencyInputProps } from "@/lib/currency";
import { useT } from "@/lib/i18n";
import { useRHFField } from "../rhfBase";

/**
 * An amount together with the currency it is denominated in.
 *
 * The two are meaningless apart, but 21 of the 39 money-bearing entities store an
 * amount with **no currency field at all** (see `docs/plan/ui/99-schema-findings.md`
 * F1 — the entire payroll and settlement surface is affected). This component is the
 * honest rendering of that: where a currency is bound it drives the amount's symbol
 * and separators; where it is not, the app-wide configured currency is assumed and
 * shown as **static text**, never as an input — an assumption must not look like a
 * stored value.
 *
 * Slots: `amount` (required), `currency`, `rate`.
 *
 * Sign and range are deliberately NOT constrained here. The schema is the single
 * source of truth for them (see the note in `@/lib/currency`), and forcing
 * non-negative in the widget silently corrupts the amounts that are legitimately
 * signed — `FinalSettlement.net_payable`, a balance after a refund.
 */
export function MoneyField({ control, bind, metas, disabled, descriptor }: CrudMoleculeProps) {
  const t = useT();
  const amountName = bind.amount;
  const currencyName = bind.currency;
  const rateName = bind.rate;

  // Watch, never read once: changing the currency must re-format the amount beside it.
  const boundCurrency = useWatch({ control, name: currencyName ?? "", disabled: !currencyName });
  const code = typeof boundCurrency === "string" && boundCurrency ? boundCurrency : CURRENCY;

  const amount = useRHFField(control, amountName ?? "");
  const currency = useRHFField(control, currencyName ?? "");
  const rate = useRHFField(control, rateName ?? "");

  // Without an amount there is nothing to denominate — a mis-bound group renders
  // nothing rather than a stray currency box.
  if (!amountName) return null;

  return (
    <Group align="flex-start" gap="sm" wrap="nowrap">
      <NumberInput
        {...currencyInputProps(code)}
        style={{ flex: 1 }}
        label={metas[amountName] ? fieldLabel(descriptor, amountName) : t("inputs.money.amount")}
        disabled={disabled}
        {...amount}
      />

      {currencyName ? (
        <TextInput
          w={90}
          label={t("inputs.money.currency")}
          maxLength={3}
          disabled={disabled}
          {...currency}
          onChange={(e) => currency.onChange(e.currentTarget.value.toUpperCase())}
        />
      ) : (
        <div>
          <Text size="sm" fw={500} mb={4}>
            {t("inputs.money.currency")}
          </Text>
          <Text
            size="sm"
            c="dimmed"
            pt={7}
            title={t("inputs.money.assumedHint", { currency: CURRENCY })}
          >
            {t("inputs.money.assumed", { currency: CURRENCY })}
          </Text>
        </div>
      )}

      {rateName && (
        <NumberInput
          w={130}
          label={fieldLabel(descriptor, rateName)}
          decimalScale={6}
          hideControls
          disabled={disabled}
          {...rate}
        />
      )}
    </Group>
  );
}
