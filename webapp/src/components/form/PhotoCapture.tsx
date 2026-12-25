import { Button, Text } from "@mantine/core";
import { IconCamera } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { isHeic, resizeImage } from "@/lib/image/resizeImage";
import s from "./photoCapture.module.css";

/**
 * One photo taken with the phone's camera and held until the form is sent: a large "Take a photo" button that
 * opens the rear camera (a file input with `capture="environment"`), then the photo's thumbnail with "Take it
 * again" and "Remove". A smaller "Choose from the gallery" is the way in for a photo already on the phone, and on a
 * desktop either button opens the file picker. The picture is made smaller before it is handed over
 * (`resizeImage`), so a camera's full-size shot still fits an upload limit on a weak signal.
 *
 * A HEIC photo a browser cannot convert (Chrome and Firefox on a desktop) comes back from `resizeImage` as it was,
 * and a service would refuse it; it is not handed over. A line under the button says so, and the person picks
 * another photo.
 *
 * Nothing is uploaded here: `onChange` gets the (resized) file, or null when it is removed.
 */
export function PhotoCapture({
  value,
  onChange,
  label,
  description,
  error,
  disabled = false,
  maxSide = 1600,
}: {
  value: File | null;
  onChange: (file: File | null) => void;
  label?: string;
  description?: string;
  error?: string;
  disabled?: boolean;
  /** The longest side kept, in pixels (default 1600). */
  maxSide?: number;
}) {
  const t = useT();
  const id = useId();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const preview = usePreview(value);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true);
    setUnsupported(false);
    try {
      const ready = await resizeImage(file, { maxSide });
      if (isHeic(ready)) {
        setUnsupported(true);
        return;
      }
      onChange(ready);
    } finally {
      setPreparing(false);
    }
  };
  const inputs = (
    <>
      <input
        ref={camera}
        id={id}
        className={s.hidden}
        type="file"
        accept="image/*"
        capture="environment"
        data-camera-input
        tabIndex={-1}
        onChange={(e) => {
          void take(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
      <input
        ref={gallery}
        className={s.hidden}
        type="file"
        accept="image/*"
        data-gallery-input
        tabIndex={-1}
        onChange={(e) => {
          void take(e.currentTarget.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
    </>
  );
  const busy = disabled || preparing;

  return (
    <div className={s.field} data-photo-capture>
      {label ? (
        <Text component="label" htmlFor={id} className={s.label}>
          {label}
        </Text>
      ) : null}
      {description ? <Text className={s.description}>{description}</Text> : null}
      {value ? (
        <div className={s.taken} data-photo-taken>
          {preview ? (
            <img className={s.thumb} src={preview} alt={t("inputs.photo.preview")} />
          ) : null}
          <div className={s.actions}>
            <Button
              variant="default"
              size="sm"
              h={40}
              disabled={busy}
              onClick={() => camera.current?.click()}
            >
              {t("inputs.photo.retake")}
            </Button>
            <button type="button" className={s.link} disabled={busy} onClick={() => onChange(null)}>
              {t("inputs.photo.remove")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            className={s.take}
            data-error={error ? true : undefined}
            disabled={busy}
            onClick={() => camera.current?.click()}
          >
            <IconCamera size={24} stroke={1.6} aria-hidden />
            {preparing ? t("inputs.photo.preparing") : t("inputs.photo.take")}
          </button>
          <button
            type="button"
            className={s.link}
            disabled={busy}
            onClick={() => gallery.current?.click()}
          >
            {t("inputs.photo.gallery")}
          </button>
        </>
      )}
      {inputs}
      {unsupported ? (
        <span className={s.error} role="alert" data-photo-unsupported>
          {t("inputs.photo.heicUnsupported")}
        </span>
      ) : null}
      {error ? (
        <span className={s.error} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** A temporary address for showing a chosen picture, released when it is replaced or the field goes. */
function usePreview(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || typeof URL.createObjectURL !== "function") {
      setUrl(null);
      return;
    }
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
}
