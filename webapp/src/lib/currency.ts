import { CURRENCY, LOCALE } from "@/lib/config";

/**
 * Money-field detection + locale-aware NumberInput props, shared by the list
 * columns (display: `formatCurrency`), the form engine (input:
 * `RHFCurrencyInput`) and inline cell editing (`CurrencyCell`). One regex, one
 * source of truth — so a field that *reads* as money in the table also *edits*
 * as money everywhere.
 *
 * The actual amount formatting lives in `@/lib/format` (`formatCurrency`, driven
 * by VITE_LOCALE / VITE_CURRENCY); this module only answers "is this field
 * money?" and derives the Mantine `NumberInput` props for the configured
 * locale/currency.
 */

/** Field names that represent a monetary amount (snake_case or camelCase).
 *  Extend the alternation per project for domain-specific names. */
export const MONEY_FIELD = /(price|amount|total|fee|cost|balance|salary|allowance|subtotal)/i;

/** Whether a field name should be treated as a monetary amount. */
export function isMoneyField(name: string): boolean {
  return MONEY_FIELD.test(name);
}

/**
 * Derive Mantine `NumberInput` formatting props for CURRENCY/LOCALE from the
 * platform `Intl.NumberFormat` parts: currency symbol/prefix, plus the locale's
 * grouping and decimal separators. The component still emits a plain `number`
 * (the schema contract) — these only affect display.
 */
function deriveCurrencyInputProps(currency: string = CURRENCY) {
  const format = new Intl.NumberFormat(LOCALE, { style: "currency", currency });
  const parts = format.formatToParts(1234567.89);
  // The currency's own scale: rupiah and yen have no minor unit, dollars have two, dinars three.
  const decimalScale = format.resolvedOptions().maximumFractionDigits ?? 2;
  const firstInteger = parts.findIndex((p) => p.type === "integer");
  const prefix = parts
    .slice(0, firstInteger === -1 ? 0 : firstInteger)
    .filter((p) => p.type === "currency" || p.type === "literal")
    .map((p) => p.value)
    .join("");
  const thousandSeparator = parts.find((p) => p.type === "group")?.value ?? ",";
  // From the locale's plain numbers: a currency with no minor unit (rupiah) writes no decimal part at all, so
  // its own parts cannot say which mark the locale uses, and a guess of "." would clash with Indonesian grouping.
  const decimalSeparator =
    parts.find((p) => p.type === "decimal")?.value ??
    new Intl.NumberFormat(LOCALE).formatToParts(1.5).find((p) => p.type === "decimal")?.value ??
    ".";
  // No `min`/`allowNegative` here: these are display-only formatting props, and
  // forcing non-negative silently corrupts legitimately-negative money fields
  // (`balance`, `total` after a refund/adjustment). Sign/range constraints
  // belong to the schema (the single source of truth), not the input widget.
  return {
    prefix: prefix || undefined,
    thousandSeparator,
    decimalSeparator,
    decimalScale,
    hideControls: true,
  } as const;
}

/**
 * How many decimals a currency has ("IDR" 0, "USD" 2, "KWD" 3), by the platform's own table.
 * An unknown or malformed code reads as the configured currency.
 */
export function currencyScale(code?: string | null): number {
  return currencyInputProps(code).decimalScale;
}

/** Mantine `NumberInput` props for the configured currency convention. Spread
 *  these onto a NumberInput; it still emits a plain `number`. */
export const CURRENCY_INPUT_PROPS = deriveCurrencyInputProps();

const propsByCurrency = new Map<string, ReturnType<typeof deriveCurrencyInputProps>>([
  [CURRENCY, CURRENCY_INPUT_PROPS],
]);

/**
 * The same props for an ARBITRARY currency, for records that carry their own code
 * rather than using the app-wide one (`Expense.currency`, `SalesInvoice.currency`, …).
 * `CURRENCY_INPUT_PROPS` covers the single-currency case and stays the default.
 *
 * Results are cached per code — `Intl.NumberFormat` construction is not free and a
 * money input re-derives on every keystroke otherwise. An unknown or malformed code
 * falls back to the configured currency rather than throwing, so a bad value in one
 * row cannot break the form.
 */
export function currencyInputProps(code?: string | null) {
  const key = code?.trim().toUpperCase();
  if (!key) return CURRENCY_INPUT_PROPS;
  const hit = propsByCurrency.get(key);
  if (hit) return hit;
  try {
    const derived = deriveCurrencyInputProps(key);
    propsByCurrency.set(key, derived);
    return derived;
  } catch {
    return CURRENCY_INPUT_PROPS;
  }
}
