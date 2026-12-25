import { CurrencyInput } from "@/components/form/CurrencyInput";
import { currencyInputProps } from "@/lib/currency";
import { useCellEditor } from "./CellEditorFrame";
import type { CellEditorProps } from "./types";

/** The currency a row carries its amounts in, when it carries one ("IDR", "USD"); else the configured one. */
export function rowCurrency(row?: Record<string, unknown>): string | undefined {
  const code = row?.currency ?? row?.currency_code;
  return typeof code === "string" && /^[A-Za-z]{3}$/.test(code) ? code.toUpperCase() : undefined;
}

/**
 * The input props for a money cell: the currency's symbol, separators and its own decimal scale (rupiah has
 * none, so a typed "74000,5" cannot happen), read from the row's currency when it has one.
 */
export function moneyCellProps(row?: Record<string, unknown>) {
  return currencyInputProps(rowCurrency(row));
}

/** money: the shared `CurrencyInput`, so a cell edits an amount exactly as the form and the presenter show it. */
export function CurrencyCell({ row }: CellEditorProps) {
  const { draft, setDraft, fieldProps } = useCellEditor();
  return (
    <CurrencyInput
      {...moneyCellProps(row)}
      {...fieldProps}
      value={(draft as number | string | null | undefined) ?? ""}
      onChange={setDraft}
      inputMode="numeric"
    />
  );
}
