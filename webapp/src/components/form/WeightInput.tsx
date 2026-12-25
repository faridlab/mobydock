import { NumberInput, type NumberInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * A weight, stepped in tenths. It sets no bounds, decimals or unit of its own:
 * the schema says what a weight field accepts and in which unit, and a weight
 * field may be a goal's 0–100 share, a package's maximum in any unit, or zero.
 * An input that clamped to one use's range would quietly save a different
 * number than the one typed. A screen that knows its unit passes `suffix`, and
 * its bounds as `min`/`max`.
 */
export type WeightInputProps = NumberInputProps;

export function WeightInput(props: WeightInputProps) {
  return <NumberInput step={0.1} {...props} />;
}

export function RHFWeightInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<WeightInputProps, "value" | "onChange" | "error">) {
  return <WeightInput {...props} {...useRHFField(control, name)} />;
}
