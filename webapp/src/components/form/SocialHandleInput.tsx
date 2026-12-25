import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { normalizeHandle } from "@/lib/validators";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** Social handle — lowercased, leading `@` stripped (mobile SocialHandleTextField). */
export interface SocialHandleInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

export function SocialHandleInput({ value, onChange, ...props }: SocialHandleInputProps) {
  return (
    <TextInput
      leftSection="@"
      placeholder="username"
      value={value ?? ""}
      onChange={(e) => onChange?.(normalizeHandle(e.currentTarget.value))}
      {...props}
    />
  );
}

export function RHFSocialHandleInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<SocialHandleInputProps, "value" | "onChange" | "error">) {
  return <SocialHandleInput {...props} {...useRHFField(control, name)} />;
}
