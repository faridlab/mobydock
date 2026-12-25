import { TextInput, type TextInputProps } from "@mantine/core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import {
  clampMinor,
  formatMinor,
  limitBroken,
  type Minor,
  type MinorOptions,
  type MoneyUnits,
  moneyMarks,
  moneyUnits,
  readMinor,
  typedText,
} from "@/lib/minorMoney";

/** `value` and `onChange` speak in whole minor units; the text in the field is the input's business. */
export interface MinorMoneyInputProps
  extends Omit<
    TextInputProps,
    "value" | "defaultValue" | "onChange" | "type" | "leftSection" | "rightSection"
  > {
  /** The amount in minor units (cents, sen), a safe integer, or null for none. */
  value: Minor | null | undefined;
  onChange: (value: Minor | null) => void;
  /** The ISO currency code: it sets the symbol, the decimals and the minor unit. The app's currency when left out. */
  currency?: string | null;
  /** The locale that sets the grouping and decimal marks and the symbol's side. The app's locale when left out. */
  locale?: string;
  /** Minor units per major unit as a power of ten, when the currency's own is not what the service stores. */
  exponent?: number;
  /** Fraction digits the field takes; the currency's own by default (none for rupiah), never more than the exponent. */
  decimals?: number;
  /** The least amount, in minor units. Zero unless `allowNegative`. */
  min?: Minor;
  /** The most amount, in minor units. */
  max?: Minor;
  /** Money entry is not negative unless a screen says so (a refund, an adjustment). */
  allowNegative?: boolean;
  /**
   * What happens to an amount outside `min` and `max`. `"blur"` (the default) holds it inside the limits when the
   * field loses focus. `"none"` leaves it as typed, marks the field invalid and says which limit it breaks.
   */
  clampBehavior?: "blur" | "none";
  /** Draw the currency symbol beside the digits (the default). */
  showSymbol?: boolean;
}

/**
 * The fraction digits the field takes for this value: the currency's own, or all the minor unit has when the
 * value carries a fraction the currency does not write (hundredths of a rupiah), so it is shown and read back as it is.
 */
function digitsFor(value: Minor | null | undefined, units: MoneyUnits): number {
  if (value === null || value === undefined || !Number.isSafeInteger(value)) return units.decimals;
  return value % 10 ** (units.exponent - units.decimals) !== 0 ? units.exponent : units.decimals;
}

/** The input's own text is held while it is being typed; it follows the parent's number otherwise. */
function textOf(value: Minor | null | undefined, opts: MinorOptions): string {
  return value === null || value === undefined
    ? ""
    : formatMinor(value, { ...opts, symbol: false });
}

/**
 * An amount of money as an integer count of minor units. The field shows what the currency and the locale write
 * (rupiah whole with dot grouping, dollars with two decimals, euros with the symbol after) while the value in and
 * out is the integer the service stores: "12,50" typed in a dollar field is 1250, "196.000" in a rupiah field is
 * 19_600_000. No floating-point number is made on the way, so "0.1 + 0.2" cannot happen and a cent never drifts.
 *
 * - **Typing:** only digits, the locale's one decimal mark (none for a currency without decimals) and, with
 *   `allowNegative`, a leading minus go in. Digits are grouped as you type and the caret stays past the same
 *   digits. A pasted amount with a decimal where the currency has none is cut at the mark, never read ten times
 *   larger. A half-typed "-" or "12," is held by the field and sent as nothing until it is an amount.
 * - **Leaving:** the text is written out in full (a missing cent digit added: "12.5" becomes "12.50").
 * - **Limits:** `min` and `max` are minor units. By default an amount outside them is held inside on blur;
 *   `clampBehavior="none"` keeps it, marks the field invalid and names the limit.
 * - **An amount with a fraction the currency does not show** (19_600_050 of rupiah) is shown in full and kept as
 *   it is, never rounded away.
 *
 * A plain controlled component, like `MoneyInput`; for react-hook-form wrap it with a controller. `MoneyInput`
 * (a number in major units) stays for forms whose service holds major units.
 */
export function MinorMoneyInput({
  value,
  onChange,
  currency,
  locale,
  exponent,
  decimals,
  min,
  max,
  allowNegative = false,
  clampBehavior = "blur",
  showSymbol = true,
  error,
  onBlur,
  ...rest
}: MinorMoneyInputProps) {
  const t = useT();
  const opts = useMemo<MinorOptions>(
    () => ({ currency, locale, exponent, decimals }),
    [currency, locale, exponent, decimals],
  );
  const marks = useMemo(() => moneyMarks(opts), [opts]);
  const units = useMemo(
    () => moneyUnits(currency, { exponent, decimals }),
    [currency, exponent, decimals],
  );
  const limits = useMemo(
    () => ({ min: min ?? (allowNegative ? undefined : 0), max }),
    [min, max, allowNegative],
  );

  const [text, setText] = useState(() => textOf(value, opts));
  const field = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const read = (from: string, n: Minor | null | undefined) =>
    readMinor(from, { ...opts, allowNegative, fractionDigits: digitsFor(n, units) });

  // Follow the parent's number, but keep a half-typed text the number cannot say ("-", "12,").
  useEffect(() => {
    setText((now) => {
      const held = readMinor(now, {
        ...opts,
        allowNegative,
        fractionDigits: digitsFor(value, units),
      }).minor;
      return held === (value ?? null) ? now : textOf(value, opts);
    });
  }, [value, opts, units, allowNegative]);

  useLayoutEffect(() => {
    const at = caret.current;
    if (at !== null && field.current && document.activeElement === field.current) {
      field.current.setSelectionRange(at, at);
    }
    caret.current = null;
  });

  const broken = value === null || value === undefined ? null : limitBroken(value, limits);
  const message =
    clampBehavior === "none" && broken
      ? t(broken === "below" ? "shared.money.min" : "shared.money.max", {
          amount: formatMinor(broken === "below" ? limits.min : limits.max, { ...opts }),
        })
      : null;

  const width = (s: string) => `calc(${Math.max(s.trim().length, 1)}ch + 1.25rem)`;
  const prefix = showSymbol ? marks.prefix.trim() : "";
  const suffix = showSymbol ? marks.suffix.trim() : "";

  return (
    <TextInput
      inputMode={units.decimals > 0 ? "decimal" : "numeric"}
      autoComplete="off"
      {...rest}
      ref={field}
      leftSection={prefix || undefined}
      leftSectionWidth={prefix ? width(prefix) : undefined}
      leftSectionPointerEvents="none"
      rightSection={suffix || undefined}
      rightSectionWidth={suffix ? width(suffix) : undefined}
      rightSectionPointerEvents="none"
      value={text}
      error={error ?? message ?? undefined}
      aria-invalid={error || message ? true : undefined}
      onChange={(event) => {
        const el = event.currentTarget;
        const typed = typedText(el.value, el.selectionStart ?? el.value.length, {
          ...opts,
          allowNegative,
          fractionDigits: digitsFor(value, units),
        });
        setText(typed.text);
        caret.current = typed.caret;
        const reading = read(typed.text, value);
        if (reading.status === "ok") onChange(reading.minor);
        else if (reading.status === "empty") onChange(null);
      }}
      onBlur={(event) => {
        const reading = read(text, value);
        if (reading.status === "ok") {
          const held = clampBehavior === "blur" ? clampMinor(reading.minor, limits) : reading.minor;
          setText(textOf(held, opts));
          if (held !== reading.minor || held !== value) onChange(held);
        } else if (reading.status === "empty") {
          setText("");
        } else {
          // Not an amount ("-", ","): go back to what the parent holds.
          setText(textOf(value, opts));
        }
        onBlur?.(event);
      }}
    />
  );
}
