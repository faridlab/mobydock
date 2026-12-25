import { NumberInput, type NumberInputProps } from "@mantine/core";
import { CURRENCY_INPUT_PROPS } from "@/lib/currency";

/**
 * Currency amount input. A thin wrapper over Mantine `NumberInput` that applies
 * the configured currency convention (symbol/prefix, locale separators and the
 * currency's own decimal scale — see `CURRENCY_INPUT_PROPS`, derived from VITE_LOCALE /
 * VITE_CURRENCY). Mantine handles the formatting natively, so the component
 * still emits a plain `number`, matching the generated schema's numeric fields.
 *
 * Plain controlled component (not RHF-bridged) so it spreads cleanly under
 * @mantine/form; for react-hook-form use `RHFCurrencyInput` from ./inputs.
 */
export interface CurrencyInputProps
  extends Omit<NumberInputProps, "prefix" | "thousandSeparator" | "decimalSeparator"> {}

export function CurrencyInput(props: CurrencyInputProps) {
  // The decimal scale comes from the currency (rupiah has none); pass `decimalScale` to override it.
  return <NumberInput {...CURRENCY_INPUT_PROPS} {...props} />;
}
