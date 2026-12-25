import { type TagsInputProps as MantineProps, TagsInput as MantineTagsInput } from "@mantine/core";
import { type FieldValues, useController } from "react-hook-form";
import type { RHFBaseProps } from "./rhfBase";

/**
 * Multi-tag chip input on Mantine `TagsInput` (covers mobile TagsTextField).
 * Emits `string[]`. `data` acts as the optional whitelist/suggestions; `maxTags`
 * caps the count. Duplicates are rejected by Mantine.
 */
export type TagsInputProps = MantineProps;

export function TagsInput(props: TagsInputProps) {
  return <MantineTagsInput clearable {...props} />;
}

export function RHFTagsInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<TagsInputProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <TagsInput
      {...props}
      value={field.value ?? []}
      onChange={field.onChange}
      onBlur={field.onBlur}
      error={fieldState.error?.message}
    />
  );
}
