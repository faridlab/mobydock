import { HoverCard } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconPhoto } from "@tabler/icons-react";
import { useState } from "react";
import type { RecordPictureSpec } from "@/data/types";
import { useT } from "@/lib/i18n";
import { initialsOf } from "@/lib/initials";
import s from "./recordPicture.module.css";

export type { RecordPictureSpec };

/** The preview's width on hover, in pixels. */
export const PREVIEW_WIDTH = 240;

/**
 * A record's picture, before its name: a photo tile with a hairline and rounded corners, cropped to fill;
 * a grey tile with a photo mark when the record has no photo (or it fails to load); or, for a person, a
 * round avatar with their initials under the photo.
 *
 * `size` is the tile's height (40 on a list row). A wide tile (a banner) is 80 by 45 at that size. The
 * image is lazy and has its width and height set, so nothing moves as it arrives. With `preview`, a photo
 * shows larger (240px) after the pointer rests on it, on a screen with a fine pointer only: a touch screen
 * has no hover, so it opens the record instead.
 */
export function RecordPicture({
  picture,
  name,
  size = 40,
  preview = false,
}: {
  picture: RecordPictureSpec;
  /** The record's name: the avatar's initials and the preview's description. */
  name: string;
  size?: number;
  preview?: boolean;
}) {
  const t = useT();
  const [broken, setBroken] = useState(false);
  const canHover = useMediaQuery("(hover: hover) and (pointer: fine)") ?? false;
  const src = broken ? null : picture.src;

  if (picture.kind === "avatar") {
    return (
      <span
        className={`bb-thumb ${s.avatar}`}
        data-shape="round"
        style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.34)) }}
        aria-hidden
      >
        {/* Letters of the name's words only: "Budi · 4/5" reads "B", never "B·". */}
        {initialsOf(
          name
            .split(/\s+/)
            .filter((w) => /^\p{L}/u.test(w))
            .join(" "),
          "?",
        )}
        {src ? (
          <img
            className={s.img}
            src={src}
            alt=""
            width={size}
            height={size}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
          />
        ) : null}
      </span>
    );
  }

  const wide = picture.shape === "wide";
  const height = wide ? Math.round(size * 1.125) : size;
  const width = wide ? Math.round((height * 16) / 9) : size;

  if (!src) {
    const none = t("list.picture.none");
    return (
      <span
        className={`bb-thumb ${s.tile} ${s.empty}`}
        data-shape={picture.shape}
        data-empty
        role="img"
        aria-label={none}
        title={none}
        style={{ width, height }}
      >
        <IconPhoto size={Math.round(Math.min(width, height) * 0.45)} stroke={1.5} />
      </span>
    );
  }

  const tile = (
    <span
      className={`bb-thumb ${s.tile}`}
      data-shape={picture.shape}
      data-preview={preview && canHover ? true : undefined}
      style={{ width, height }}
    >
      <img
        className={s.img}
        src={src}
        alt=""
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
      />
    </span>
  );
  if (!preview || !canHover) return tile;

  const previewHeight = wide ? Math.round((PREVIEW_WIDTH * 9) / 16) : PREVIEW_WIDTH;
  return (
    <HoverCard openDelay={450} closeDelay={80} position="right-start" withinPortal shadow="md">
      <HoverCard.Target>{tile}</HoverCard.Target>
      <HoverCard.Dropdown p={6} className={s.preview}>
        <img
          className={s.previewImg}
          src={src}
          alt={name}
          width={PREVIEW_WIDTH}
          height={previewHeight}
          loading="lazy"
          decoding="async"
          data-picture-preview
        />
      </HoverCard.Dropdown>
    </HoverCard>
  );
}
