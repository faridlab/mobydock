import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * NPWP (tax ID) number (mobile NPWPTextField). Stored as typed: the 15-digit
 * form is written with dots and a dash, the 16-digit form without, and a field
 * capped at 16 characters cannot hold the 20-character masked form — so the
 * input adds no mask and cuts nothing; the schema's check says what is wrong.
 */
export interface NpwpInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

export function NpwpInput({ value, onChange, ...props }: NpwpInputProps) {
  return (
    <TextInput
      inputMode="numeric"
      placeholder="XX.XXX.XXX.X-XXX.XXX"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.currentTarget.value)}
      {...props}
    />
  );
}

export function RHFNpwpInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<NpwpInputProps, "value" | "onChange" | "error">) {
  return <NpwpInput {...props} {...useRHFField(control, name)} />;
}
