import { NumberInput, TextInput } from "@mantine/core";
import type { FocusEventHandler, KeyboardEventHandler } from "react";
import { currencyInputProps } from "@/lib/currency";
import { MoneyInput } from "../form/MoneyInput";
import type { BulkColumn, BulkValue } from "./bulkEdit";
import s from "./bulkEdit.module.css";

interface InputExtras {
  id?: string;
  onFocus?: FocusEventHandler<HTMLInputElement>;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  [attr: `data-${string}`]: string | undefined;
}

/** A typed value turned into what a cell holds: a number, text, or nothing. Undefined when it is not yet a number. */
export function toBulkValue(
  kind: BulkColumn["kind"],
  raw: number | string | null,
): BulkValue | undefined {
  if (raw === null || raw === "") return null;
  if (kind === "text") return String(raw);
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

export interface BulkFieldProps<T> {
  column: BulkColumn<T>;
  value: BulkValue;
  /** Called with every typed change that reads as a value (a half-typed "-" does not). */
  onChange: (value: BulkValue) => void;
  ariaLabel: string;
  disabled?: boolean;
  /** What is wrong, in words: red, under the field, and the field is marked invalid. */
  error?: string;
  /** What saves but needs a look: amber, under the field. An error takes its place. */
  warning?: string;
  /** Spread on the input itself: focus and key handlers, `data-` markers. */
  inputProps?: InputExtras;
}

/**
 * The one field a bulk-edit cell and a quick-fill row are made of: text, a number, money or a percent, in the
 * cell-input token (soft well, 10px radius, a 2px indigo ring on focus, red on an error, amber on a warning).
 * Its height follows `--bulk-control` (32px in a table, 44px in a stacked card).
 */
export function BulkField<T>({
  column,
  value,
  onChange,
  ariaLabel,
  disabled,
  error,
  warning,
  inputProps,
}: BulkFieldProps<T>) {
  const common = {
    "aria-label": ariaLabel,
    disabled,
    placeholder: column.placeholder,
    // The words sit under the field and are tied to it (`aria-describedby`) by the field's own wrapper.
    error: error || undefined,
    description: !error && warning ? warning : undefined,
    inputWrapperOrder: ["label", "input", "description", "error"] as (
      | "label"
      | "input"
      | "description"
      | "error"
    )[],
    classNames: { input: s.input, error: s.hint, description: s.hintWarn, wrapper: s.wrapper },
    ...inputProps,
  };
  const kind = column.kind ?? "text";

  if (kind === "text") {
    return (
      <TextInput
        {...common}
        value={typeof value === "string" ? value : value === null ? "" : String(value)}
        onChange={(e) => onChange(toBulkValue("text", e.currentTarget.value) ?? null)}
      />
    );
  }

  if (kind === "money") {
    return (
      <MoneyInput
        {...common}
        currency={column.currency}
        allowNegative={column.allowNegative}
        value={typeof value === "number" ? value : null}
        onChange={(next) => onChange(next)}
        inputMode="numeric"
        withKeyboardEvents={false}
      />
    );
  }

  const decimals = column.decimals ?? (kind === "percent" ? 2 : 0);
  const marks = currencyInputProps(column.currency);
  return (
    <NumberInput
      {...common}
      value={typeof value === "number" ? value : value === null ? "" : String(value)}
      onChange={(raw) => {
        const next = toBulkValue(kind, raw as number | string);
        if (next !== undefined) onChange(next);
      }}
      suffix={kind === "percent" ? "%" : undefined}
      decimalScale={decimals}
      decimalSeparator={marks.decimalSeparator}
      thousandSeparator={kind === "number" ? marks.thousandSeparator : undefined}
      allowNegative={column.allowNegative ?? false}
      hideControls
      withKeyboardEvents={false}
      inputMode={decimals > 0 ? "decimal" : "numeric"}
    />
  );
}
