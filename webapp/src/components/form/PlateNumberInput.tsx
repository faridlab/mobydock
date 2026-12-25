import { TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { formatPlate } from "@/lib/validators";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** Vehicle plate formatted "B 1234 ABC" as typed (mobile PlateNumberTextField). */
export interface PlateNumberInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
}

export function PlateNumberInput({ value, onChange, ...props }: PlateNumberInputProps) {
  return (
    <TextInput
      placeholder="B 1234 ABC"
      value={value ?? ""}
      onChange={(e) => onChange?.(formatPlate(e.currentTarget.value))}
      {...props}
    />
  );
}

export function RHFPlateNumberInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<PlateNumberInputProps, "value" | "onChange" | "error">) {
  return <PlateNumberInput {...props} {...useRHFField(control, name)} />;
}
