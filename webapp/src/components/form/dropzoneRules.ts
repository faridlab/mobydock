/**
 * The checks an image drop area makes before anything is sent: kept free of
 * React so the words a person reads when a file is turned away can be tested
 * on their own.
 */

import { t } from "@/lib/i18n/core";

/** The image types a drop area takes when the caller names none. */
export const DEFAULT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** The default size cap per file: 10 MB. */
export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

/** The video types a drop area takes when the caller names none: MP4, which every browser plays. */
export const DEFAULT_VIDEO_TYPES = ["video/mp4"] as const;

/** The default size cap for a video: 50 MB. */
export const DEFAULT_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

const TYPE_WORDS: Record<string, string> = {
  "image/jpeg": "JPEG",
  "image/jpg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "image/gif": "GIF",
  "image/avif": "AVIF",
  "image/svg+xml": "SVG",
  "image/heic": "HEIC",
  "video/mp4": "MP4",
  "video/webm": "WebM",
  "video/quicktime": "MOV",
};

/** "JPEG, PNG or WebP": the accepted types as a person says them. */
export function typesInWords(types: readonly string[]): string {
  const words = [
    ...new Set(types.map((t) => TYPE_WORDS[t] ?? t.replace(/^(image|video)\//, "").toUpperCase())),
  ];
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} ${t("common.or")} ${words[words.length - 1]}`;
}

/** "10 MB", "500 KB": a byte count rounded the way a size limit is read. */
export function sizeInWords(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The line under a drop area: what it takes, how big, and how many more. */
export function limitsInWords(opts: {
  types: readonly string[];
  maxBytes: number;
  multiple: boolean;
  remaining?: number;
}): string {
  const parts = [
    typesInWords(opts.types),
    t(opts.multiple ? "inputs.drop.upToEach" : "inputs.drop.upTo", {
      size: sizeInWords(opts.maxBytes),
    }),
  ];
  if (opts.multiple && opts.remaining !== undefined && Number.isFinite(opts.remaining)) {
    parts.push(t("inputs.drop.moreFit", { count: opts.remaining }));
  }
  return parts.join(" · ");
}

export interface Refusal {
  name: string;
  why: string;
}

/**
 * Splits a drop into the files to send, in the order given, and the files
 * turned away with the reason in plain words. `remaining` is how many more the
 * field holds; files past it are refused rather than the whole drop.
 */
export function sortDrop(
  files: readonly File[],
  opts: {
    types: readonly string[];
    maxBytes: number;
    remaining: number;
    /** A field that holds one image: a second file in the same drop is refused. */
    single?: boolean;
    validate?: (file: File) => string | null;
  },
): { take: File[]; refused: Refusal[] } {
  const take: File[] = [];
  const refused: Refusal[] = [];
  // A zone that takes only videos says "video" where an image zone says "image".
  const videos = opts.types.length > 0 && opts.types.every((type) => type.startsWith("video/"));
  for (const file of files) {
    const own = opts.validate?.(file);
    if (opts.types.length > 0 && !opts.types.includes(file.type)) {
      refused.push({
        name: file.name,
        why: t(videos ? "inputs.drop.notVideo" : "inputs.drop.notType", {
          types: typesInWords(opts.types),
        }),
      });
    } else if (file.size > opts.maxBytes) {
      refused.push({
        name: file.name,
        why: t("inputs.drop.tooLarge", { size: sizeInWords(opts.maxBytes) }),
      });
    } else if (own) {
      refused.push({ name: file.name, why: own });
    } else if (opts.single && take.length >= 1) {
      refused.push({
        name: file.name,
        why: t(videos ? "inputs.drop.oneVideoAtATime" : "inputs.drop.oneAtATime"),
      });
    } else if (take.length >= opts.remaining) {
      refused.push({
        name: file.name,
        why:
          opts.remaining <= 0
            ? t("inputs.drop.noRoom")
            : t("inputs.drop.onlyMoreFit", { count: opts.remaining }),
      });
    } else {
      take.push(file);
    }
  }
  return { take, refused };
}
