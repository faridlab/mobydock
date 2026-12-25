import { Badge, Box, Group, Text } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { UploadSession } from "@/crud/uploadSession";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "@/lib/api/adapters/types";
import { api, getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { isHeic, type ResizeOptions, resizeImage } from "@/lib/image/resizeImage";
import { PhotoLightbox } from "../page/PhotoStrip";
import { SortableGrid } from "../SortableGrid";
import { DEFAULT_IMAGE_TYPES, DEFAULT_VIDEO_MAX_BYTES, DEFAULT_VIDEO_TYPES } from "./dropzoneRules";
import { ImageDropzone } from "./ImageDropzone";
import { ImagePreview } from "./ImagePreview";
import { RemoveButton } from "./RemoveButton";
import s from "./recordGallery.module.css";
import { VideoPreview } from "./VideoPreview";

export interface RecordGalleryProps {
  /** Whose files these are; `null` while the form has no key for its record yet. */
  owner: RecordFileOwner | null;
  /** Makes the owner when a photo is picked and there is none yet (a new record's key); `null` when it cannot. */
  ensureOwner?: () => RecordFileOwner | null;
  /** The backend's files; without one the gallery says uploads are not available. */
  adapter: RecordFilesAdapter | undefined;
  /** How many files the owner may hold (1 draws a single image). */
  max: number;
  /** The files as the form has them (a record's own list, read with it). */
  initial?: readonly RecordFile[];
  /** Read the owner's files from the backend when the gallery opens (a saved record). */
  load?: boolean;
  /** The person changed the files: the list as it now stands. */
  onChange?: (files: RecordFile[]) => void;
  /** The form's upload session, which removes this gallery's uploads when the save does not happen. */
  session?: UploadSession | null;
  resize?: ResizeOptions | false;
  /**
   * Largest file taken before it is shrunk, in bytes (default 10 MB for photos, 50 MB for videos); the backend
   * checks the shrunk one.
   */
  maxBytes?: number;
  /**
   * What the gallery holds: photos (default), or videos, which are sent as they are (never shrunk), uploaded as
   * the owner's `kind` `video`, MP4 unless `types` says otherwise, and drawn as players.
   */
  media?: "image" | "video";
  types?: readonly string[];
  /** The gallery's accessible name. */
  label: string;
  disabled?: boolean;
  /** The tile's side in px (default 112). */
  size?: number;
}

/** The smallest place, from 0, that none of `files` holds: a new file never takes one already held. */
export function freeOrder(files: readonly RecordFile[]): number {
  const held = new Set(files.map((f) => f.order).filter((o): o is number => typeof o === "number"));
  let n = 0;
  while (held.has(n)) n++;
  return n;
}

const describe = (e: unknown) => getErrorMessage(e, "");

/**
 * A record's photos, uploaded the moment they are picked and kept in the order the person puts them in: the
 * first is the main one. Each tile shows a stored photo with a way to remove it; a photo is moved by dragging it,
 * or with the keyboard (Space, the arrows, Space). The last tile takes new photos, as many as still fit. With
 * `max` 1 it is a single image whose new photo replaces the old one.
 *
 * A HEIC photo that the browser cannot convert to a JPEG (`resizeImage` hands it back as it was) is not uploaded;
 * the problem line says so and the person picks another photo.
 *
 * It knows no endpoint: the backend's `RecordFilesAdapter` stores, removes and orders the files, and the form's
 * upload session removes what was uploaded when the save does not happen.
 */
export function RecordGallery({
  owner,
  ensureOwner,
  adapter,
  max,
  initial,
  load = false,
  onChange,
  session,
  resize = {},
  maxBytes,
  media = "image",
  types,
  label,
  disabled = false,
  size = 112,
}: RecordGalleryProps) {
  const t = useT();
  const [files, setFiles] = useState<RecordFile[]>(() => [...(initial ?? [])]);
  const [problem, setProblem] = useState<string | null>(null);
  // The photo shown large, by its file's id, so a reorder or a removal never opens another one.
  const [viewing, setViewing] = useState<string | null>(null);
  const current = useRef(files);
  current.current = files;
  const single = max === 1;
  const video = media === "video";
  const accepted = types ?? (video ? DEFAULT_VIDEO_TYPES : DEFAULT_IMAGE_TYPES);
  const largest = maxBytes ?? (video ? DEFAULT_VIDEO_MAX_BYTES : undefined);
  const nameOf = (i: number) =>
    t(video ? "inputs.gallery.video" : "inputs.gallery.photo", { n: i + 1 });

  const change = useCallback(
    (next: RecordFile[]) => {
      current.current = next;
      setFiles(next);
      onChange?.(next);
    },
    [onChange],
  );

  // A saved record's files are read as they stand, so the gallery never shows a list older than the backend's.
  const ownerKey = owner ? `${owner.table}/${owner.id}/${owner.directory}` : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only when the owner changes
  useEffect(() => {
    if (!load || !owner || !adapter) return;
    let stop = false;
    adapter.list(api, owner).then(
      (list) => {
        if (stop) return;
        current.current = list;
        setFiles(list);
      },
      (e) => !stop && setProblem(describe(e) || t("inputs.gallery.loadFailed")),
    );
    return () => {
      stop = true;
    };
  }, [load, ownerKey, adapter]);

  // Uploads the save did not keep are gone: stop drawing them.
  useEffect(
    () =>
      session?.onDiscarded((ids) => {
        const next = current.current.filter((f) => !ids.includes(f.id));
        if (next.length !== current.current.length) change(next);
      }),
    [session, change],
  );

  if (!adapter) {
    return (
      <Text fz="sm" c="dimmed">
        {t("inputs.gallery.unavailable")}
      </Text>
    );
  }

  const upload = async (picked: File) => {
    // A video goes as it is: only a photo is shrunk in the browser.
    const shrink = !video && resize !== false;
    const file = shrink ? await resizeImage(picked, resize) : picked;
    // A HEIC photo the browser could not turn into a JPEG would be refused by the service: say so here, before
    // anything is sent and before a new record is given a key for it.
    if (shrink && isHeic(file)) throw new Error(t("inputs.gallery.heicUnsupported"));
    const found = owner ?? ensureOwner?.() ?? null;
    if (!found) throw new Error(t("inputs.gallery.noOwner"));
    const to: RecordFileOwner = video ? { ...found, kind: "video" } : found;
    const before = current.current;
    const stored = await adapter.upload(api, to, file, freeOrder(before));
    session?.track({ file: stored, owner: to });
    if (single && before.length) {
      // The new photo replaces the old one, which goes only once the new one is stored.
      for (const old of before) {
        await adapter.remove(api, old, to).catch(() => undefined);
        session?.forget(old.id);
      }
      change([stored]);
    } else {
      change([...current.current, stored]);
    }
    setProblem(null);
  };

  const remove = async (file: RecordFile) => {
    if (!owner) return;
    setProblem(null);
    try {
      await adapter.remove(api, file, owner);
      session?.forget(file.id);
      change(current.current.filter((f) => f.id !== file.id));
    } catch (e) {
      setProblem(describe(e) || t("inputs.gallery.removeFailed"));
    }
  };

  const reorder = adapter.reorder;
  const move = async (ids: string[]) => {
    if (!owner || !reorder) return;
    const before = current.current;
    const byId = new Map(before.map((f) => [f.id, f]));
    const next = ids.flatMap((id, i) => {
      const f = byId.get(id);
      return f ? [{ ...f, order: i }] : [];
    });
    change(next);
    setProblem(null);
    try {
      await reorder(api, owner, ids);
    } catch (e) {
      change(before);
      setProblem(describe(e) || t("inputs.gallery.reorderFailed"));
    }
  };

  const room = Math.max(0, max - files.length);
  const adder =
    !disabled && (single || room > 0) ? (
      <ImageDropzone
        variant="tile"
        size={size}
        multiple={!single}
        remaining={single ? undefined : room}
        types={accepted}
        maxBytes={largest}
        media={media}
        showLimits={false}
        label={
          video
            ? t(single && files.length ? "inputs.gallery.replaceVideo" : "inputs.gallery.addVideo")
            : t(single && files.length ? "inputs.gallery.replace" : "inputs.gallery.add")
        }
        onUpload={upload}
        onProblem={setProblem}
        disabled={!owner && !ensureOwner}
      />
    ) : null;

  const tile = (f: RecordFile, i: number) => (
    <Box className={s.tile} style={{ width: size, height: size }}>
      {video ? (
        <VideoPreview src={f.url} label={nameOf(i)} />
      ) : (
        // Pressed, the photo opens large. A drag starts only once the pointer moves, so a press stays a press, and
        // the keys that pick a tile up to move it act on the tile itself, not on this button inside it.
        <button
          type="button"
          className={s.view}
          aria-label={t("inputs.gallery.view", { n: i + 1 })}
          onClick={() => setViewing(f.id)}
        >
          <ImagePreview src={f.url} alt={nameOf(i)} fit="cover" />
        </button>
      )}
      {i === 0 && !single ? (
        <Badge className={s.primary} size="xs" radius="sm">
          {t("inputs.gallery.primary")}
        </Badge>
      ) : null}
      {disabled ? null : (
        <span className={s.remove}>
          <RemoveButton
            label={t(video ? "inputs.gallery.removeVideo" : "inputs.gallery.remove", { n: i + 1 })}
            onClick={() => void remove(f)}
          />
        </span>
      )}
    </Box>
  );

  return (
    <div className={s.root} data-record-gallery>
      <PhotoLightbox
        photo={(() => {
          const i = files.findIndex((f) => f.id === viewing);
          return i === -1 ? null : { src: files[i].url, alt: nameOf(i) };
        })()}
        onClose={() => setViewing(null)}
      />
      {single ? (
        <Group gap="sm" align="flex-start">
          {files[0] ? tile(files[0], 0) : null}
          {adder}
        </Group>
      ) : (
        <Group gap="sm" align="flex-start" wrap="wrap">
          <SortableGrid
            items={files}
            getId={(f) => f.id}
            label={label}
            nameOf={(_f, i) => nameOf(i)}
            disabled={disabled || !reorder || files.length < 2}
            onReorder={(ids) => void move(ids)}
            renderItem={(f, i, handle) => (
              <div {...handle} className={s.handle}>
                {tile(f, i)}
              </div>
            )}
          />
          {adder}
        </Group>
      )}
      {single ? null : (
        <Text fz="xs" c="dimmed" mt={6}>
          {t("inputs.gallery.count", { count: files.length, max })}
          {reorder && files.length > 1 ? ` · ${t("inputs.gallery.orderHint")}` : ""}
        </Text>
      )}
      {problem ? (
        <Text fz="xs" c="red" mt={4} role="alert">
          {problem}
        </Text>
      ) : null}
    </div>
  );
}
