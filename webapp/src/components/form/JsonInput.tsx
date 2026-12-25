import { JsonInput as MantineJsonInput, type JsonInputProps as MantineProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { useT } from "@/lib/i18n";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * JSON editor on Mantine `JsonInput` (covers mobile JSONTextField). Validates +
 * pretty-formats on blur; stores the raw JSON string.
 */
export type JsonInputProps = MantineProps;

export function JsonInput(props: JsonInputProps) {
  const t = useT();
  return (
    <MantineJsonInput
      validationError={t("inputs.json.invalid")}
      formatOnBlur
      autosize
      minRows={4}
      {...props}
    />
  );
}

export function RHFJsonInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<JsonInputProps, "value" | "onChange" | "error">) {
  return <JsonInput {...props} {...useRHFField(control, name)} />;
}
