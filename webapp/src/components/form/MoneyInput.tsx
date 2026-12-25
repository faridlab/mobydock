import { NumberInput, type NumberInputProps } from "@mantine/core";
import { useEffect, useState } from "react";
import { currencyInputProps } from "@/lib/currency";

/** `value` and `onChange` speak in numbers; the field's own text is the input's business. */
export interface MoneyInputProps
  extends Omit<
    NumberInputProps,
    | "value"
    | "defaultValue"
    | "onChange"
    | "prefix"
    | "suffix"
    | "thousandSeparator"
    | "decimalSeparator"
    | "decimalScale"
    | "hideControls"
  > {
  /** The amount, or null for none. */
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  /** The ISO currency code: it sets the prefix ("Rp"), the separators and the scale. The app's currency when left out. */
  currency?: string | null;
  /** Rupiah and yen have no minor unit and dollars have two; set a scale to override the currency's own. */
  decimalScale?: number;
  /** Money entry is not negative unless a screen says so (a refund, an adjustment). */
  allowNegative?: boolean;
}

const asNumber = (v: number | string): number | null | undefined =>
  typeof v === "number" ? v : v === "" ? null : undefined;

/**
 * An amount of money: the currency's prefix and decimal scale (IDR has none), the locale's thousands separator
 * while typing and after, and the value as a number.
 *
 * The number is rounded to the scale before it is given back, so what the parent holds is what the field
 * shows ("19.99", never "19.990000000000002"), and a half-typed state ("1.", "-") is held by the field until
 * it reads as a number, so typing a decimal point never loses it.
 *
 * Plain controlled component, like `CurrencyInput`; for react-hook-form wrap it with a controller.
 */
export function MoneyInput({
  value,
  onChange,
  currency,
  decimalScale,
  allowNegative = false,
  ...rest
}: MoneyInputProps) {
  const base = currencyInputProps(currency);
  const scale = decimalScale ?? base.decimalScale;
  // What the field shows. It follows the parent's number, but keeps a half-typed string the number cannot say.
  const [shown, setShown] = useState<number | string>(value ?? "");

  useEffect(() => {
    setShown((now) => (asNumber(now) === (value ?? null) ? now : (value ?? "")));
  }, [value]);

  return (
    <NumberInput
      inputMode={scale > 0 ? "decimal" : "numeric"}
      {...rest}
      prefix={base.prefix}
      thousandSeparator={base.thousandSeparator}
      decimalSeparator={base.decimalSeparator}
      decimalScale={scale}
      allowNegative={allowNegative}
      hideControls
      value={shown}
      onChange={(next) => {
        setShown(next);
        const number = asNumber(next);
        if (number === undefined) return;
        onChange(number === null ? null : roundTo(number, scale));
      }}
    />
  );
}

/** A number rounded to `scale` decimals, by moving the point in text so binary fractions do not leak in. */
export function roundTo(value: number, scale: number): number {
  if (!Number.isFinite(value)) return value;
  return Number(`${Math.round(Number(`${value}e${scale}`))}e-${scale}`);
}
