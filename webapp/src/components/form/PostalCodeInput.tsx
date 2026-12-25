import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * A postal code (mobile PostalCodeTextField). Stored as typed: an Indonesian
 * code is five digits, but a postal code elsewhere has letters and a space
 * ("SW1A 1AA"), so the input neither drops characters nor caps the length —
 * the schema says what a field accepts.
 */
export interface PostalCodeInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

export function PostalCodeInput({ value, onChange, ...props }: PostalCodeInputProps) {
  return (
    <TextInput
      placeholder="12345"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.currentTarget.value)}
      {...props}
    />
  );
}

export function RHFPostalCodeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<PostalCodeInputProps, "value" | "onChange" | "error">) {
  return <PostalCodeInput {...props} {...useRHFField(control, name)} />;
}
