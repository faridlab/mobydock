import { NumberInput, type NumberInputProps } from "@mantine/core";
import { type FieldValues, useController } from "react-hook-form";
import type { RHFBaseProps } from "./rhfBase";

/**
 * Integer quantity with +/- steppers on Mantine `NumberInput` (covers mobile
 * QuantityStepper / QuantityTextField). Clamps to `min`/`max`; emits a number.
 */
export type QuantityStepperProps = NumberInputProps;

export function QuantityStepper({ min = 0, max = 999, step = 1, ...props }: QuantityStepperProps) {
  return (
    <NumberInput
      min={min}
      max={max}
      step={step}
      clampBehavior="strict"
      allowDecimal={false}
      allowNegative={min < 0}
      {...props}
    />
  );
}

export function RHFQuantityStepper<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<QuantityStepperProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <QuantityStepper
      {...props}
      value={field.value ?? props.min ?? 0}
      onChange={(v) => field.onChange(Number(v) || 0)}
      onBlur={field.onBlur}
      error={fieldState.error?.message}
    />
  );
}
