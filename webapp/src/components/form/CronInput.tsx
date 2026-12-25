import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { useT } from "@/lib/i18n";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** Cron expression field (mobile CronTextField). Validation via `cronSchema`. */
export type CronInputProps = TextInputProps;

export function CronInput(props: CronInputProps) {
  const t = useT();
  return (
    <TextInput
      placeholder="0 0 * * *"
      description={t("inputs.cron.format")}
      styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)" } }}
      {...props}
    />
  );
}

export function RHFCronInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<CronInputProps, "value" | "onChange" | "error">) {
  return <CronInput {...props} {...useRHFField(control, name)} />;
}
