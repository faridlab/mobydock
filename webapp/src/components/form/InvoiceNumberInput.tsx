import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Invoice number field with a fixed prefix and optional auto-number suggestion
 * (mobile InvoiceNumberTextField). `existingNumbers` flags duplicates via the
 * `error` returned by the caller / schema.
 */
export interface InvoiceNumberInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
  prefix?: string;
}

export function InvoiceNumberInput({
  value,
  onChange,
  prefix = "INV-",
  ...props
}: InvoiceNumberInputProps) {
  return (
    <TextInput
      leftSection={prefix}
      leftSectionWidth={48}
      placeholder="000001"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.currentTarget.value.toUpperCase())}
      {...props}
    />
  );
}

export function RHFInvoiceNumberInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<InvoiceNumberInputProps, "value" | "onChange" | "error">) {
  return <InvoiceNumberInput {...props} {...useRHFField(control, name)} />;
}
