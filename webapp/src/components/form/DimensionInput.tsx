import { Group, Input, NumberInput, Stack, Text } from "@mantine/core";
import { type FieldValues, useController } from "react-hook-form";
import { useT } from "@/lib/i18n";
import type { RHFBaseProps } from "./rhfBase";

/** L × W × H dimensions (mobile DimensionTextField). */
export interface Dimensions {
  length: number | null;
  width: number | null;
  height: number | null;
}

export interface DimensionInputProps {
  value?: Dimensions;
  onChange?: (value: Dimensions) => void;
  label?: React.ReactNode;
  error?: React.ReactNode;
  unit?: string;
}

const EMPTY: Dimensions = { length: null, width: null, height: null };

export function DimensionInput({
  value = EMPTY,
  onChange,
  label,
  error,
  unit = "cm",
}: DimensionInputProps) {
  const t = useT();
  const set = (k: keyof Dimensions, v: number | string) =>
    onChange?.({ ...value, [k]: v === "" ? null : Number(v) });
  const field = (k: keyof Dimensions, ph: string) => (
    <NumberInput
      placeholder={ph}
      suffix={` ${unit}`}
      min={0}
      allowNegative={false}
      decimalScale={2}
      value={value[k] ?? ""}
      onChange={(v) => set(k, v)}
      style={{ flex: 1 }}
    />
  );
  return (
    <Stack gap={4}>
      {label && <Input.Label>{label}</Input.Label>}
      <Group gap="xs" wrap="nowrap">
        {field("length", t("inputs.dimension.length"))}
        <Text c="dimmed">×</Text>
        {field("width", t("inputs.dimension.width"))}
        <Text c="dimmed">×</Text>
        {field("height", t("inputs.dimension.height"))}
      </Group>
      {error && <Input.Error>{error}</Input.Error>}
    </Stack>
  );
}

export function RHFDimensionInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<DimensionInputProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <DimensionInput
      {...props}
      value={field.value ?? EMPTY}
      onChange={field.onChange}
      error={fieldState.error?.message}
    />
  );
}
