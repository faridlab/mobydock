import { ActionIcon, Box, Button, Loader, Text } from "@mantine/core";
import { Dropzone } from "@mantine/dropzone";
import { useMediaQuery } from "@mantine/hooks";
import { IconCamera, IconPhoto, IconPhotoUp, IconVideoPlus, IconX } from "@tabler/icons-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { t as tNow } from "@/lib/i18n/core";
import { shrinkToFit } from "@/lib/image/resizeImage";
import { PHONE_QUERY } from "../page/StickyActionBar";
import {
  DEFAULT_IMAGE_TYPES,
  DEFAULT_MAX_BYTES,
  limitsInWords,
  type Refusal,
  sortDrop,
} from "./dropzoneRules";
import s from "./imageDropzone.module.css";

export interface ImageDropzoneProps {
  /**
   * Sends one file. Called once per file, one at a time and in the order they
   * were dropped, so an order that means something (a product's photos) is
   * kept. The component knows no endpoint: the caller sends the file through
   * its own API client.
   */
  onUpload: (file: File) => Promise<unknown>;
  /** After a run of uploads ends: how many went through and how many failed. */
  onSettled?: (result: { added: number; failed: number }) => void;
  /** Takes several images in one drop. */
  multiple?: boolean;
  /** How many more images the field holds (multiple only; unlimited when left out). */
  remaining?: number;
  /** Accepted MIME types (default JPEG, PNG and WebP). */
  types?: readonly string[];
  /** Largest file accepted, in bytes (default 10 MB). */
  maxBytes?: number;
  /**
   * A photo over `maxBytes` is drawn smaller in the browser, its longer side at most this many pixels, instead of
   * being refused. Left out, it is refused.
   */
  shrinkTo?: number;
  /** A check of the caller's own; a string is the reason the file is refused. */
  validate?: (file: File) => string | null;
  /** Turns a failed upload into the words shown beside the file. */
  describeError?: (error: unknown) => string;
  /** `area`: a wide drop area. `tile`: a square that sits in a grid of images. */
  variant?: "area" | "tile";
  /** The tile's side in pixels. */
  size?: number;
  /** The words in the drop area or tile; a sensible default is used. */
  label?: string;
  /**
   * The words on a touch screen, where nothing can be dropped (a phone, a tablet): a tap opens the photo picker.
   * A sensible default is used; ignored for a tile, whose words never mention dropping.
   */
  touchLabel?: string;
  /**
   * Tile only: what is stored now (an image), drawn inside the tile. The tile
   * stays the drop target, and the label shows over it under the pointer.
   */
  preview?: ReactNode;
  /** Says the accepted types and size under a tile (default on). */
  showLimits?: boolean;
  /**
   * Reports a refused or failed file to the caller instead of listing it under
   * the zone: for a small tile whose screen already has a place for messages.
   * A failed file is then dropped rather than kept for another try.
   */
  onProblem?: (message: string) => void;
  /**
   * On a phone or a touch screen, two 48px buttons under the area: "Take photo" opens the rear camera
   * (`capture="environment"`) and "Gallery" the photo picker (several at once with `multiple`). The files they
   * bring are checked and sent like dropped ones. Area only.
   */
  camera?: boolean;
  /** What the zone takes, for its mark: a photo (default) or a video. The accepted types are still `types`. */
  media?: "image" | "video";
  disabled?: boolean;
}

type Item = { id: number; file: File; state: "waiting" | "sending" | "failed"; error?: string };

let seq = 0;

const defaultDescribe = (e: unknown) => getErrorMessage(e, tNow("inputs.drop.uploadFailed"));

/**
 * A drop area for images: drag files onto it, or click or press Enter to pick
 * them. Each file is checked first (type, size, room left) and a refused one
 * says why in plain words. Accepted files upload at once, one after another;
 * a failed one stays listed with a way to try again. What is already stored
 * is drawn by the caller, beside or around this.
 */
export function ImageDropzone({
  onUpload,
  onSettled,
  multiple = false,
  remaining,
  types = DEFAULT_IMAGE_TYPES,
  maxBytes = DEFAULT_MAX_BYTES,
  shrinkTo,
  validate,
  describeError = defaultDescribe,
  variant = "area",
  size = 140,
  label,
  touchLabel,
  preview,
  showLimits = true,
  onProblem,
  camera = false,
  media = "image",
  disabled = false,
}: ImageDropzoneProps) {
  const t = useT();
  const [items, setItems] = useState<Item[]>([]);
  const [refused, setRefused] = useState<Refusal[]>([]);
  const queue = useRef<Item[]>([]);
  const running = useRef(false);
  const tally = useRef({ added: 0, failed: 0 });
  // The latest callbacks, read by the upload loop without restarting it.
  const latest = useRef({ onUpload, onSettled, describeError, onProblem });
  latest.current = { onUpload, onSettled, describeError, onProblem };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const publish = useCallback(() => {
    if (mounted.current) setItems([...queue.current]);
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    for (;;) {
      const next = queue.current.find((i) => i.state === "waiting");
      if (!next) break;
      next.state = "sending";
      publish();
      try {
        await latest.current.onUpload(next.file);
        queue.current = queue.current.filter((i) => i !== next);
        tally.current.added += 1;
      } catch (e) {
        const why = latest.current.describeError(e);
        tally.current.failed += 1;
        if (latest.current.onProblem) {
          queue.current = queue.current.filter((i) => i !== next);
          latest.current.onProblem(`${next.file.name}: ${why}`);
        } else {
          next.state = "failed";
          next.error = why;
        }
      }
      publish();
    }
    running.current = false;
    const result = tally.current;
    tally.current = { added: 0, failed: 0 };
    if (result.added > 0 || result.failed > 0) latest.current.onSettled?.(result);
  }, [publish]);

  const busy = items.filter((i) => i.state !== "failed");
  const room = multiple ? (remaining ?? Number.POSITIVE_INFINITY) - busy.length : 1;

  const onDrop = async (dropped: File[]) => {
    // Only a drop with something to shrink waits; every other one is checked at once.
    const files =
      shrinkTo && dropped.some((f) => f.size > maxBytes)
        ? await Promise.all(dropped.map((f) => shrinkToFit(f, maxBytes, { maxSide: shrinkTo })))
        : dropped;
    const waiting = queue.current.filter((i) => i.state !== "failed").length;
    const { take, refused: turnedAway } = sortDrop(files, {
      types,
      maxBytes,
      remaining: Math.max(0, multiple ? (remaining ?? Number.POSITIVE_INFINITY) - waiting : 1),
      single: !multiple,
      validate,
    });
    if (onProblem) {
      if (turnedAway.length) onProblem(turnedAway.map((r) => `${r.name}: ${r.why}`).join("; "));
    } else setRefused(turnedAway);
    if (take.length === 0) return;
    queue.current = [
      ...queue.current,
      ...take.map((file) => ({ id: ++seq, file, state: "waiting" as const })),
    ];
    publish();
    void pump();
  };

  const retry = (item: Item) => {
    item.state = "waiting";
    item.error = undefined;
    publish();
    void pump();
  };
  const dismiss = (item: Item) => {
    queue.current = queue.current.filter((i) => i !== item);
    publish();
  };

  const sending = busy.length > 0;
  const total = busy.length;
  const at = items.findIndex((i) => i.state === "sending") + 1;
  const limits = limitsInWords({
    types,
    maxBytes,
    multiple,
    remaining: multiple ? remaining : undefined,
  });
  const full = multiple && room <= 0 && !sending;
  // A touch screen cannot drop a file, so its words ask for a tap; a pointer that can hover keeps "drop or browse".
  const touch = useMediaQuery("(hover: none) and (pointer: coarse)") ?? false;
  const words =
    variant === "tile"
      ? (label ?? t(multiple ? "inputs.drop.addMany" : "inputs.drop.addOne"))
      : touch
        ? (touchLabel ?? t(multiple ? "inputs.drop.tapMany" : "inputs.drop.tapOne"))
        : (label ?? t(multiple ? "inputs.drop.dropMany" : "inputs.drop.dropOne"));

  const failed = items.filter((i) => i.state === "failed");
  const tiled = variant === "tile";
  const phone = useMediaQuery(PHONE_QUERY) ?? false;
  const showCamera = camera && !tiled && (touch || phone);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  // A picked file goes through the same checks as a dropped one; the input is emptied so the same photo can
  // be picked again.
  const picked = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length) onDrop(files);
  };

  return (
    <Box className={s.wrap} data-variant={variant} style={tiled ? { width: size } : undefined}>
      <Dropzone
        onDrop={onDrop}
        multiple={multiple}
        disabled={disabled || full}
        activateOnKeyboard
        inputProps={{ accept: types.join(","), "aria-label": words }}
        className={s.zone}
        classNames={{ inner: s.dzInner }}
        data-variant={variant}
        data-busy={sending || undefined}
        style={variant === "tile" ? { width: size, height: size } : undefined}
      >
        {tiled && preview && !sending ? (
          <div className={s.preview}>
            {preview}
            <span className={s.scrim}>{words}</span>
          </div>
        ) : (
          <div className={s.inner}>
            <span className={s.badge} aria-hidden>
              {sending ? (
                <Loader size={16} color="var(--bb-ink-2)" />
              ) : media === "video" ? (
                <IconVideoPlus size={18} stroke={1.6} />
              ) : (
                <IconPhotoUp size={18} stroke={1.6} />
              )}
            </span>
            {/* A small tile has room for the mark alone; its name is still read out. */}
            {tiled && size < 100 ? null : (
              <span className={s.title}>
                {sending
                  ? total > 1
                    ? t("inputs.drop.uploadingOf", { at: at || 1, total })
                    : t("inputs.drop.uploading")
                  : full
                    ? t("inputs.drop.full")
                    : words}
              </span>
            )}
            {variant === "area" && showLimits ? <span className={s.limits}>{limits}</span> : null}
          </div>
        )}
      </Dropzone>
      {showCamera ? (
        <div className={s.cameraRow}>
          <Button
            variant="default"
            h={48}
            radius="xl"
            leftSection={<IconCamera size={18} stroke={1.6} />}
            disabled={disabled || full}
            onClick={() => cameraInput.current?.click()}
          >
            {t("inputs.drop.camera")}
          </Button>
          <Button
            variant="default"
            h={48}
            radius="xl"
            leftSection={<IconPhoto size={18} stroke={1.6} />}
            disabled={disabled || full}
            onClick={() => galleryInput.current?.click()}
          >
            {t("inputs.drop.gallery")}
          </Button>
          <input
            ref={cameraInput}
            type="file"
            accept={types.join(",")}
            capture="environment"
            hidden
            data-camera-input
            onChange={(e) => picked(e.currentTarget)}
          />
          <input
            ref={galleryInput}
            type="file"
            accept={types.join(",")}
            multiple={multiple}
            hidden
            data-gallery-input
            onChange={(e) => picked(e.currentTarget)}
          />
        </div>
      ) : null}
      {tiled && showLimits ? (
        <Text className={s.limits} mt={6}>
          {limits}
        </Text>
      ) : null}

      {refused.length > 0 || failed.length > 0 ? (
        <ul className={s.issues} aria-live="polite">
          {refused.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two dropped files may share a name
            <li key={`${r.name}-${i}`} className={s.issue}>
              <span className={s.issueText}>
                <b>{r.name}</b> {r.why}
              </span>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t("inputs.drop.dismissNote", { name: r.name })}
                onClick={() => setRefused((list) => list.filter((x) => x !== r))}
              >
                <IconX size={14} />
              </ActionIcon>
            </li>
          ))}
          {failed.map((item) => (
            <li key={item.id} className={s.issue}>
              <span className={s.issueText}>
                <b>{item.file.name}</b> {item.error}
              </span>
              <Button size="compact-xs" variant="light" onClick={() => retry(item)}>
                {t("common.retry")}
              </Button>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t("inputs.drop.dismiss", { name: item.file.name })}
                onClick={() => dismiss(item)}
              >
                <IconX size={14} />
              </ActionIcon>
            </li>
          ))}
        </ul>
      ) : null}
    </Box>
  );
}
