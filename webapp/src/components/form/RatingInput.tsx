import { Input, Rating, type RatingProps, Stack } from "@mantine/core";
import { type FieldValues, useController } from "react-hook-form";
import type { RHFBaseProps } from "./rhfBase";

/** Star rating on Mantine `Rating` (covers mobile RatingTextField). Emits a number. */
export interface RatingInputProps extends RatingProps {
  label?: React.ReactNode;
  error?: React.ReactNode;
}

export function RatingInput({ label, error, ...props }: RatingInputProps) {
  return (
    <Stack gap={4}>
      {label && <Input.Label>{label}</Input.Label>}
      <Rating {...props} />
      {error && <Input.Error>{error}</Input.Error>}
    </Stack>
  );
}

export function RHFRatingInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<RatingInputProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <RatingInput
      {...props}
      value={Number(field.value) || 0}
      onChange={field.onChange}
      error={fieldState.error?.message}
    />
  );
}
