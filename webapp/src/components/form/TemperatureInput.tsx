import { NumberInput, type NumberInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** Temperature with a unit suffix (mobile TemperatureTextField). */
export interface TemperatureInputProps extends NumberInputProps {
  unit?: string;
}

export function TemperatureInput({ unit = "°C", ...props }: TemperatureInputProps) {
  return <NumberInput decimalScale={1} suffix={` ${unit}`} {...props} />;
}

export function RHFTemperatureInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<TemperatureInputProps, "value" | "onChange" | "error">) {
  return <TemperatureInput {...props} {...useRHFField(control, name)} />;
}
