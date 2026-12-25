import { IconPhotoOff } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";

/**
 * A stored image as a preview (a logo, an icon, a cover), filling the box it is put in. When the image cannot
 * be loaded (a moved file, a host that refuses it) the browser's broken mark never shows: the box turns into
 * the calm grey "no photo" tile with a crossed-out photo mark, and `onBroken` tells the screen, which says so
 * in words beside it ("The image could not be loaded"). A new `src` is tried again.
 *
 *   <ImageDropzone variant="tile" preview={<ImagePreview src={logo} alt="Logo" onBroken={setBroken} />} … />
 */
export function ImagePreview({
  src,
  alt,
  fit = "contain",
  onBroken,
}: {
  src: string;
  alt: string;
  /** How the image fills the box: whole (`contain`, a logo) or cropped (`cover`, a photo). */
  fit?: "contain" | "cover";
  /** Called with true when the image fails to load, and with false when a new `src` is tried. */
  onBroken?: (broken: boolean) => void;
}) {
  const t = useT();
  const [broken, setBroken] = useState(false);

  // A different image gets its own chance to load.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the image itself changes
  useEffect(() => {
    setBroken(false);
    onBroken?.(false);
  }, [src]);

  if (broken) {
    const words = t("shared.image.broken");
    return (
      <span
        role="img"
        aria-label={words}
        title={words}
        data-broken
        style={{
          display: "grid",
          placeItems: "center",
          width: "100%",
          height: "100%",
          background: "var(--bb-chip)",
          color: "var(--bb-faint)",
        }}
      >
        <IconPhotoOff size="40%" stroke={1.5} aria-hidden />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      style={{ width: "100%", height: "100%", objectFit: fit }}
      onError={() => {
        setBroken(true);
        onBroken?.(true);
      }}
    />
  );
}
