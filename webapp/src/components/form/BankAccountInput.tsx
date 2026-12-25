import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * A bank account number, grouped in fours for reading (mobile
 * BankAccountTextField).
 *
 * The grouping is presentational: what is stored is what was typed, with only
 * the grouping spaces taken out. Nothing else is dropped and nothing is cut
 * short — an IBAN carries letters, some banks print dashes, and the schema
 * says how long a number may be.
 */
export interface BankAccountInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

/** `123456789012` → `1234 5678 9012`; spaces only, every character kept. */
export function groupInFours(value: string): string {
  return value
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

export function BankAccountInput({ value, onChange, ...props }: BankAccountInputProps) {
  return (
    <TextInput
      placeholder="1234 5678 9012"
      value={value ? groupInFours(value) : ""}
      onChange={(e) => onChange?.(e.currentTarget.value.replace(/\s+/g, ""))}
      {...props}
    />
  );
}

export function RHFBankAccountInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<BankAccountInputProps, "value" | "onChange" | "error">) {
  return <BankAccountInput {...props} {...useRHFField(control, name)} />;
}
