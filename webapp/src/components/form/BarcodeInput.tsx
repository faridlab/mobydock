import { ActionIcon, TextInput, type TextInputProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { useT } from "@/lib/i18n";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Barcode / SKU field — uppercased (mobile BarcodeTextField). Pass `onScan` to
 * show a scan button; the actual scanner integration is the caller's (web has no
 * built-in hardware scanner).
 */
export interface BarcodeInputProps extends Omit<TextInputProps, "value" | "onChange"> {
  value?: string;
  onChange?: (value: string) => void;
  onScan?: () => void;
}

export function BarcodeInput({ value, onChange, onScan, ...props }: BarcodeInputProps) {
  const t = useT();
  return (
    <TextInput
      placeholder={t("inputs.barcode.placeholder")}
      value={value ?? ""}
      onChange={(e) => onChange?.(e.currentTarget.value.toUpperCase().trim())}
      rightSection={
        onScan ? (
          <ActionIcon
            variant="subtle"
            color="gray"
            onClick={onScan}
            aria-label={t("inputs.barcode.scan")}
          >
            ▤
          </ActionIcon>
        ) : null
      }
      {...props}
    />
  );
}

export function RHFBarcodeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<BarcodeInputProps, "value" | "onChange" | "error">) {
  return <BarcodeInput {...props} {...useRHFField(control, name)} />;
}
