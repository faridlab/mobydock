import { Button, Text } from "@mantine/core";
import { Dropzone } from "@mantine/dropzone";
import { IconFileText, IconFileUpload } from "@tabler/icons-react";
import { useId } from "react";
import { useT } from "@/lib/i18n";
import { sizeInWords } from "./dropzoneRules";
import s from "./fileDrop.module.css";

/**
 * A place to choose one file and hold it until the form is sent (a catalog to import, a sheet to read): a soft
 * well with a dashed edge that says what it takes, opens the file picker when clicked and takes a file dropped on
 * it. Once a file is chosen it shows its name and size, with "Change" and "Remove". Nothing is uploaded here: the
 * form sends the file with the rest.
 *
 * `extensions` (".xlsx", ".ndjson") narrow the picker and the drop; the caller's own check still decides
 * (`error` says why a file was turned away).
 */
export function FileDrop({
  value,
  onChange,
  label,
  description,
  extensions,
  maxBytes,
  error,
  disabled = false,
}: {
  value: File | null;
  onChange: (file: File | null) => void;
  label: string;
  description?: string;
  /** The file name endings it takes, with their dot. */
  extensions: readonly string[];
  /** The largest file it takes, said under the well. */
  maxBytes?: number;
  error?: string;
  disabled?: boolean;
}) {
  const t = useT();
  const id = useId();
  const kinds = extensions.join(", ");
  const limit = maxBytes ? t("inputs.file.limit", { kinds, size: sizeInWords(maxBytes) }) : kinds;
  return (
    <div className={s.field} data-file-drop>
      <Text component="label" htmlFor={id} className={s.label}>
        {label}
      </Text>
      {description ? <Text className={s.description}>{description}</Text> : null}
      {value ? (
        <div className={s.chosen} data-file-chosen>
          <IconFileText size={22} stroke={1.5} className={s.icon} aria-hidden />
          <div className={s.chosenText}>
            <span className={s.name}>{value.name}</span>
            <span className={s.size}>{sizeInWords(value.size)}</span>
          </div>
          <Button variant="default" size="xs" disabled={disabled} onClick={() => onChange(null)}>
            {t("inputs.file.remove")}
          </Button>
        </div>
      ) : (
        <Dropzone
          id={id}
          className={s.zone}
          multiple={false}
          disabled={disabled}
          accept={{ "application/octet-stream": [...extensions] }}
          onDrop={(files) => onChange(files[0] ?? null)}
          onReject={(rejections) => {
            const file = rejections[0]?.file;
            // A file of another kind is still handed on, so the caller's own check says why it cannot be used.
            if (file) onChange(file);
          }}
          data-error={error ? true : undefined}
        >
          <div className={s.inner}>
            <IconFileUpload size={26} stroke={1.5} className={s.icon} aria-hidden />
            <span className={s.prompt}>{t("inputs.file.choose")}</span>
            <span className={s.limit}>{limit}</span>
          </div>
        </Dropzone>
      )}
      {error ? (
        <Text className={s.error} role="alert">
          {error}
        </Text>
      ) : null}
    </div>
  );
}
