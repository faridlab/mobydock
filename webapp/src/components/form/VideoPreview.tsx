import { IconVideoOff } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";

/**
 * A stored video as a preview, filling the box it is put in: its first frame, with the browser's own controls to
 * play it there. Only the video's details are read until it is played (`preload="metadata"`), so a page of
 * records does not download whole videos. When the video cannot be loaded or played (a moved file, a format the
 * browser does not play) the box turns into the calm grey tile with a crossed-out video mark, as `ImagePreview`
 * does for an image, and `onBroken` tells the screen. A new `src` is tried again.
 */
export function VideoPreview({
  src,
  label,
  onBroken,
}: {
  src: string;
  /** What the video is, for a screen reader ("Video 1"). */
  label: string;
  onBroken?: (broken: boolean) => void;
}) {
  const t = useT();
  const [broken, setBroken] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the video itself changes
  useEffect(() => {
    setBroken(false);
    onBroken?.(false);
  }, [src]);

  if (broken) {
    const words = t("shared.video.broken");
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
        <IconVideoOff size="40%" stroke={1.5} aria-hidden />
      </span>
    );
  }
  return (
    // The controls let a person play it on demand.
    // biome-ignore lint/a11y/useMediaCaption: a preview of an uploaded file, which carries no caption track
    <video
      src={src}
      aria-label={label}
      controls
      preload="metadata"
      playsInline
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        objectFit: "cover",
        background: "var(--bb-chip)",
      }}
      onError={() => {
        setBroken(true);
        onBroken?.(true);
      }}
    />
  );
}
