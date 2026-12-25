import { ActionIcon, Box, Group, Stack, Text } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { useRef } from "react";
import { useT } from "@/lib/i18n";
import { AuthedImage } from "./AuthedImage";
import { DEFAULT_IMAGE_TYPES } from "./dropzoneRules";
import { ImageDropzone } from "./ImageDropzone";

/**
 * Image upload field: a drop area (drag, click or keyboard) with previews of
 * what is stored and a way to remove each.
 *
 * Value contract: one image URL (`multiple` off, matching `*_url` fields) or a
 * list of URLs (`multiple` on). The component knows no endpoint: `onUpload`
 * sends the file through `@/lib/api` and resolves its URL, which keeps the
 * transport-layering rule.
 *
 * Plain controlled component; for react-hook-form use `RHFImageUploadInput`
 * from ./inputs.
 */
export interface ImageUploadBaseProps {
  /** Sends the file to storage and resolves its URL. */
  onUpload: (file: File) => Promise<string>;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  disabled?: boolean;
  /** Largest file accepted, in bytes (default 10 MB). */
  maxSize?: number;
  /** Accepted MIME types (default JPEG, PNG and WebP). */
  accept?: readonly string[];
}

export type ImageUploadInputProps = ImageUploadBaseProps &
  (
    | {
        multiple?: false;
        value: string | null | undefined;
        onChange: (url: string | null) => void;
        maxFiles?: never;
      }
    | {
        multiple: true;
        value: readonly string[] | null | undefined;
        onChange: (urls: string[]) => void;
        /** How many images the field holds at most. */
        maxFiles?: number;
      }
  );

const PREVIEW = 96;

export function ImageUploadInput(props: ImageUploadInputProps) {
  const t = useT();
  const {
    onUpload,
    label,
    description,
    error,
    required,
    disabled,
    maxSize,
    accept = DEFAULT_IMAGE_TYPES,
  } = props;
  const list: string[] = props.multiple
    ? [...(props.value ?? [])]
    : props.value
      ? [props.value]
      : [];
  // Uploads finish one after another; each adds to the list as it stands then,
  // not as it stood when the drop began.
  const current = useRef(list);
  current.current = list;

  const add = async (file: File) => {
    const url = await onUpload(file);
    if (props.multiple) {
      const next = [...current.current, url];
      current.current = next;
      props.onChange(next);
    } else {
      current.current = [url];
      props.onChange(url);
    }
  };
  const remove = (url: string) => {
    if (props.multiple) props.onChange(current.current.filter((u) => u !== url));
    else props.onChange(null);
  };

  const remaining =
    props.multiple && props.maxFiles !== undefined ? props.maxFiles - list.length : undefined;

  return (
    <Stack gap={6}>
      {label ? (
        <Text component="div" fz={12.5} fw={500} c="var(--bb-ink-2)">
          {label}
          {required ? (
            <Text component="span" c="var(--bb-bad)" ml={4}>
              *
            </Text>
          ) : null}
        </Text>
      ) : null}
      {description ? (
        <Text fz={12} c="var(--bb-dim)" mt={-4}>
          {description}
        </Text>
      ) : null}

      {list.length === 0 ? (
        <ImageDropzone
          multiple={props.multiple}
          remaining={remaining}
          types={accept}
          maxBytes={maxSize}
          disabled={disabled}
          onUpload={add}
        />
      ) : (
        <Group gap={10} align="flex-start" wrap="wrap">
          {list.map((url, i) => (
            <Box key={url} pos="relative" w={PREVIEW} h={PREVIEW}>
              <AuthedImage
                src={url}
                alt={
                  props.multiple
                    ? t("inputs.image.nOf", { n: i + 1, total: list.length })
                    : t("inputs.image.current")
                }
                w={PREVIEW}
                h={PREVIEW}
                radius={12}
                fit="cover"
              />
              <ActionIcon
                pos="absolute"
                top={6}
                right={6}
                size="sm"
                radius="xl"
                variant="default"
                disabled={disabled}
                onClick={() => remove(url)}
                aria-label={
                  props.multiple
                    ? t("inputs.image.removeN", { n: i + 1 })
                    : t("inputs.image.remove")
                }
              >
                <IconX size={12} />
              </ActionIcon>
            </Box>
          ))}
          {props.multiple && (remaining === undefined || remaining > 0) ? (
            <ImageDropzone
              variant="tile"
              size={PREVIEW}
              multiple
              remaining={remaining}
              types={accept}
              maxBytes={maxSize}
              disabled={disabled}
              onUpload={add}
            />
          ) : null}
          {!props.multiple ? (
            <ImageDropzone
              variant="tile"
              size={PREVIEW}
              label={t("inputs.image.replace")}
              types={accept}
              maxBytes={maxSize}
              disabled={disabled}
              onUpload={add}
            />
          ) : null}
        </Group>
      )}

      {error ? (
        <Text fz={12} c="var(--bb-bad)">
          {error}
        </Text>
      ) : null}
    </Stack>
  );
}
