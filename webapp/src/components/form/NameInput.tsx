import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Person / business name field (mobile NameTextField + First/Last/Business
 * variants — set `label`/`placeholder` per use). Validation via `nameSchema`.
 */
export type NameInputProps = TextInputProps;

export function NameInput(props: NameInputProps) {
  return <TextInput {...props} />;
}

export function RHFNameInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<NameInputProps, "value" | "onChange" | "error">) {
  return <NameInput {...props} {...useRHFField(control, name)} />;
}
