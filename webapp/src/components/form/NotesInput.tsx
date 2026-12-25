import { Group, Text, Textarea, type TextareaProps } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Multi-line notes with an optional character counter (covers mobile
 * NotesTextField and its order/instructions/description variants — set
 * `maxLength` per use). Enforces the limit and shows `used/max`.
 */
export interface NotesInputProps extends TextareaProps {
  maxLength?: number;
  showCounter?: boolean;
}

export function NotesInput({
  maxLength,
  showCounter = true,
  value,
  onChange,
  minRows = 3,
  ...props
}: NotesInputProps) {
  const len = typeof value === "string" ? value.length : 0;
  return (
    <Textarea
      autosize
      minRows={minRows}
      maxLength={maxLength}
      value={value}
      onChange={onChange}
      inputContainer={(children) => (
        <>
          {children}
          {showCounter && maxLength != null && (
            <Group justify="flex-end" mt={2}>
              <Text size="xs" c={len >= maxLength ? "red" : "dimmed"}>
                {len}/{maxLength}
              </Text>
            </Group>
          )}
        </>
      )}
      {...props}
    />
  );
}

export function RHFNotesInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<NotesInputProps, "value" | "onChange" | "error">) {
  return <NotesInput {...props} {...useRHFField(control, name)} />;
}
