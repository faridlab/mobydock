import { NumberInput, type NumberInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * A percentage, shown with a `%` suffix. Emits a number.
 *
 * It sets no bounds or decimals of its own: a factor or a tolerance may run
 * past 100, and the schema states each field's limits, so its check reports a
 * value out of range instead of the input silently changing it. A screen that
 * knows the bounds passes `min`/`max`.
 */
export type PercentageInputProps = NumberInputProps;

export function PercentageInput(props: PercentageInputProps) {
  return <NumberInput suffix="%" {...props} />;
}

export function RHFPercentageInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<PercentageInputProps, "value" | "onChange" | "error">) {
  return <PercentageInput {...props} {...useRHFField(control, name)} />;
}
