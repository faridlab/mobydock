import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Email field (covers mobile EmailTextField). It sets only the email keyboard;
 * validation stays with the schema (its resolver in CrudForm) or the form's
 * `validateEmail` adapter in hand-written screens.
 *
 * Deliberately not `type="email"`: the browser then refuses to submit the form
 * over anything but one bare address, which blocks the fields that hold a list
 * of recipients (`email_to`, `email_cc`) or a named sender
 * ("Name <addr@example.com>"), with no message from the form itself.
 */
export type EmailInputProps = TextInputProps;

export function EmailInput(props: EmailInputProps) {
  return <TextInput inputMode="email" placeholder="email@example.com" {...props} />;
}

export function RHFEmailInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<EmailInputProps, "value" | "onChange" | "error">) {
  return <EmailInput {...props} {...useRHFField(control, name)} />;
}
