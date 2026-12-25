import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { ensureHttps } from "@/lib/validators";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** URL field that auto-prefixes `https://` on blur (mobile UrlTextField). */
export interface UrlInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

export function UrlInput({ value, onChange, onBlur, ...props }: UrlInputProps) {
  return (
    <TextInput
      type="url"
      inputMode="url"
      placeholder="https://example.com"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.currentTarget.value)}
      onBlur={(e) => {
        if (value) onChange?.(ensureHttps(value));
        onBlur?.(e);
      }}
      {...props}
    />
  );
}

export function RHFUrlInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<UrlInputProps, "value" | "onChange" | "error">) {
  return <UrlInput {...props} {...useRHFField(control, name)} />;
}
