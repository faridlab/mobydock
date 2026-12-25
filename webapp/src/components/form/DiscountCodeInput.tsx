import { Button, Group, TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { useT } from "@/lib/i18n";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Discount / voucher code — uppercased, with optional Apply/Remove actions
 * (mobile DiscountCodeTextField). `applied` switches to the success/Remove state.
 */
export interface DiscountCodeInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
  applied?: boolean;
  onApply?: () => void;
  onRemove?: () => void;
}

export function DiscountCodeInput({
  value,
  onChange,
  applied,
  onApply,
  onRemove,
  ...props
}: DiscountCodeInputProps) {
  const t = useT();
  return (
    <Group gap="xs" align="flex-end" wrap="nowrap">
      <TextInput
        style={{ flex: 1 }}
        placeholder="PROMO2026"
        value={value ?? ""}
        onChange={(e) => onChange?.(e.currentTarget.value.toUpperCase().replace(/\s/g, ""))}
        disabled={applied}
        {...props}
      />
      {(onApply || onRemove) &&
        (applied ? (
          <Button variant="light" color="red" onClick={onRemove}>
            {t("common.remove")}
          </Button>
        ) : (
          <Button onClick={onApply} disabled={!value}>
            {t("common.apply")}
          </Button>
        ))}
    </Group>
  );
}

export function RHFDiscountCodeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<DiscountCodeInputProps, "value" | "onChange" | "error">) {
  return <DiscountCodeInput {...props} {...useRHFField(control, name)} />;
}
