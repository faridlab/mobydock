import { Modal } from "@mantine/core";
import { useState } from "react";
import { ImagePreview } from "../form/ImagePreview";
import s from "./parts.module.css";

export interface PhotoStripPhoto {
  /** The image's address. */
  src: string;
  /** What the photo shows, in words: names the thumbnail for assistive technology and titles the large view. */
  alt: string;
}

/**
 * A few photos of a record as small tiles in a row (a proof, a damage report, a receipt). A tile opens its photo
 * large over the page; a photo that cannot be loaded shows the calm "no photo" tile instead of the browser's
 * broken mark. It draws nothing when there are no photos. Named by `label` for assistive technology.
 *
 * `onBroken` is the extension point for photos whose address lapses (a signed link that expires): it is told which
 * photo failed, a tile or the large view alike, so the screen can read the record again and hand back the same
 * photo with a fresh `src`. The tile and the open large view then try the new address. The strip never retries on
 * its own, so a screen that wants one retry keeps that count itself.
 */
export function PhotoStrip({
  photos,
  label,
  size = 72,
  onBroken,
}: {
  photos: readonly PhotoStripPhoto[];
  label: string;
  /** The tile's side in px. */
  size?: number;
  /** Called with a photo whose image could not be loaded. A later render may carry that photo with a new `src`. */
  onBroken?: (photo: PhotoStripPhoto) => void;
}) {
  // The large view is kept by position, so a photo handed back with a new address stays open and loads it.
  const [openAt, setOpenAt] = useState<number | null>(null);
  if (photos.length === 0) return null;
  const open = openAt === null ? null : (photos[openAt] ?? null);
  return (
    <>
      <ul className={s.photoStrip} aria-label={label}>
        {photos.map((photo, index) => (
          <li key={photo.src}>
            <button
              type="button"
              className={s.photoTile}
              style={{ width: size, height: size }}
              aria-label={photo.alt}
              onClick={() => setOpenAt(index)}
            >
              <ImagePreview
                src={photo.src}
                alt=""
                fit="cover"
                onBroken={(broken) => broken && onBroken?.(photo)}
              />
            </button>
          </li>
        ))}
      </ul>
      <PhotoLightbox photo={open} onClose={() => setOpenAt(null)} onBroken={onBroken} />
    </>
  );
}

/**
 * One photo large over the page, titled with what it shows: the large view of a `PhotoStrip` tile or of a gallery's
 * thumbnail. Open while `photo` is set; a photo that cannot be loaded shows the "no photo" tile and is handed to
 * `onBroken`.
 */
export function PhotoLightbox({
  photo,
  onClose,
  onBroken,
}: {
  photo: PhotoStripPhoto | null;
  onClose: () => void;
  onBroken?: (photo: PhotoStripPhoto) => void;
}) {
  return (
    <Modal opened={photo !== null} onClose={onClose} title={photo?.alt} centered size="lg">
      {photo ? (
        <div className={s.photoLarge}>
          <ImagePreview
            src={photo.src}
            alt={photo.alt}
            fit="contain"
            onBroken={(broken) => broken && onBroken?.(photo)}
          />
        </div>
      ) : null}
    </Modal>
  );
}
