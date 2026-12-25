import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { useT } from "@/lib/i18n";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * NIK (KTP) number (mobile NIKTextField). Offers the numeric keypad, and stores
 * what was typed: a NIK is 16 digits, and the schema's check says so when one
 * is not, rather than the input dropping or cutting characters unseen.
 */
export interface NikInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

export function NikInput({ value, onChange, ...props }: NikInputProps) {
  const t = useT();
  return (
    <TextInput
      inputMode="numeric"
      placeholder={t("inputs.nik.placeholder")}
      value={value ?? ""}
      onChange={(e) => onChange?.(e.currentTarget.value)}
      {...props}
    />
  );
}

export function RHFNikInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<NikInputProps, "value" | "onChange" | "error">) {
  return <NikInput {...props} {...useRHFField(control, name)} />;
}
