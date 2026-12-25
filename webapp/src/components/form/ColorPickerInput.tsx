import { ColorInput, type ColorInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/** Hex color picker on Mantine `ColorInput` with a swatch preview (covers mobile
 *  ColorTextField). Emits a `#RRGGBB` string. */
export type ColorPickerInputProps = ColorInputProps;

export function ColorPickerInput(props: ColorPickerInputProps) {
  return <ColorInput format="hex" {...props} />;
}

export function RHFColorPickerInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<ColorPickerInputProps, "value" | "onChange" | "error">) {
  return <ColorPickerInput {...props} {...useRHFField(control, name)} />;
}
