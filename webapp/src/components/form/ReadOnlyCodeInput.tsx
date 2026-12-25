import { ActionIcon, CopyButton, TextInput, type TextInputProps, Tooltip } from "@mantine/core";
import { type FieldValues, useController } from "react-hook-form";
import { useT } from "@/lib/i18n";
import type { RHFBaseProps } from "./rhfBase";

/**
 * Read-only auto-generated code (outlet / provider code) with a copy button and
 * monospace display. Covers mobile OutletCodeTextField / ProviderCodeTextField.
 * Not RHF-bridged — it's a display field, not an editable input.
 */
export interface ReadOnlyCodeInputProps extends Omit<TextInputProps, "readOnly" | "value"> {
  value: string;
}

export function ReadOnlyCodeInput({ value, ...props }: ReadOnlyCodeInputProps) {
  const t = useT();
  return (
    <TextInput
      readOnly
      value={value}
      styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)" } }}
      rightSection={
        <CopyButton value={value} timeout={1500}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? t("inputs.code.copied") : t("common.copy")} withArrow>
              <ActionIcon variant="subtle" color={copied ? "teal" : "gray"} onClick={copy}>
                {copied ? "✓" : "⧉"}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      }
      {...props}
    />
  );
}

/**
 * RHF bridge for `ReadOnlyCodeInput`. The field is always display-only (no
 * onChange) — it shows the generated code from the form value with a copy button.
 */
export function RHFReadOnlyCodeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<ReadOnlyCodeInputProps, "value">) {
  const { field } = useController({ control, name });
  return <ReadOnlyCodeInput {...props} value={field.value == null ? "" : String(field.value)} />;
}
