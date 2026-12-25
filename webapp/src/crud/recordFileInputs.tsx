import { Input } from "@mantine/core";
import { useCallback, useMemo, useRef, useState } from "react";
import { useController } from "react-hook-form";
import { RecordGallery } from "@/components/form/RecordGallery";
import { recordFiles } from "@/lib/api/adapters";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "@/lib/api/adapters/types";
import type { ResizeOptions } from "@/lib/image/resizeImage";
import type { CrudFieldInputProps } from "./types";
import { useUploadSession } from "./uploadSession";

/**
 * Where a resource keeps a field's files, for `recordFilesInput`. The files are rows of their own naming the
 * record (`table` and its id) and a `directory`; the field itself only carries them on the screen.
 */
export interface RecordFilesSpec {
  /** The owner's table, as the files name it. */
  table: string;
  /** The place among the owner's files these are kept in. */
  directory: string;
  /** How many files the field holds (default 5); 1 draws a single image that a new photo replaces. */
  max?: number;
  /**
   * On a new record, the form field whose value names the record until it is saved (a code the service moves to
   * the new record's id when it saves). When it is empty a random key is put in it before the first upload.
   * Without it, photos can be added only once the record is saved.
   */
  keyField?: string;
  /** How a photo is shrunk before it is sent (default: the longer side to 1600 px); `false` sends it as it is. */
  resize?: ResizeOptions | false;
  /** Largest file taken before it is shrunk, in bytes. */
  maxBytes?: number;
  /** What the field holds: photos (default) or videos (`RecordGallery`'s `media`). */
  media?: "image" | "video";
  /** The backend's files, when not the flavour's own (a test, a service of its own). */
  adapter?: RecordFilesAdapter;
}

/** A key that names a new record until it is saved: eight letters and digits. */
export function newRecordKey(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

/** A stored file as a record carries it (`{ id, fullpath, order }` on salt, `{ id, url }` elsewhere). */
export function asRecordFile(row: unknown): RecordFile | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const url = r.url ?? r.fullpath ?? r.path;
  if (r.id === undefined || r.id === null || typeof url !== "string") return null;
  const order = r.order === null || r.order === undefined ? null : Number(r.order);
  return { id: String(r.id), url, order: Number.isFinite(order) ? order : null };
}

/**
 * A field drawn as the record's photos. A resource pins it through a component of its own that names where the
 * files are kept:
 *
 *   const ProductPhotos = (p: CrudFieldInputProps) => (
 *     <RecordFilesField {...p} spec={{ table: "products", directory: "products/image", keyField: "code" }} />
 *   );
 *   export const fields = [{ field: "images", input: ProductPhotos }];
 *
 * The photos upload as they are picked, and the screen's upload session keeps or removes them with the save (see
 * `uploadSession`). The field's value follows the photos shown, so the form counts a change as unsaved; a service
 * that keeps the files apart ignores it in the record's own request.
 */
export function RecordFilesField({
  control,
  name,
  label,
  disabled,
  spec,
}: CrudFieldInputProps & { spec: RecordFilesSpec }) {
  const { table, directory, keyField: keyName, max = 5 } = spec;
  const session = useUploadSession();
  const { field, fieldState } = useController({ control, name });
  // Without a key field this reads the field itself and is never written: no field of its own is registered.
  const keyField = useController({ control, name: keyName ?? name });
  const recordId = session?.recordId;
  const key = keyName ? String(keyField.field.value ?? "") : "";
  const pickedKey = useRef<string | null>(null);

  const owner: RecordFileOwner | null = useMemo(() => {
    const id = recordId || key || pickedKey.current;
    return id ? { table, id, directory } : null;
  }, [recordId, key, table, directory]);

  // A new record gets its key the first time a photo is picked, not before: an untouched form stays unchanged.
  const setKey = keyField.field.onChange;
  const ensureOwner = useCallback((): RecordFileOwner | null => {
    if (owner) return owner;
    if (!keyName) return null;
    // Several photos dropped at once all go under the one key the first of them made.
    if (!pickedKey.current) {
      pickedKey.current = newRecordKey();
      setKey(pickedKey.current);
    }
    return { table, id: pickedKey.current, directory };
  }, [owner, keyName, setKey, table, directory]);

  // The value the form opened with; the gallery keeps its own list from there.
  const [initial] = useState(() =>
    (Array.isArray(field.value) ? field.value : [])
      .map(asRecordFile)
      .filter((f): f is RecordFile => f !== null),
  );

  // The wrapper's label is the one a form layout knows: the label-left rows show their own and hide it.
  return (
    <Input.Wrapper label={label} error={fieldState.error?.message}>
      <RecordGallery
        owner={owner}
        ensureOwner={ensureOwner}
        adapter={spec.adapter ?? recordFiles}
        max={max}
        initial={initial}
        load={Boolean(recordId)}
        onChange={(files) => field.onChange(files)}
        session={session}
        resize={spec.resize}
        maxBytes={spec.maxBytes}
        media={spec.media}
        label={label}
        disabled={disabled || !(recordId || keyName)}
      />
    </Input.Wrapper>
  );
}
