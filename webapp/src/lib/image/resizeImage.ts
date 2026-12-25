/**
 * Shrinks a photo in the browser before it is uploaded, so a picture straight from a phone camera fits a
 * service's size limit and loads fast: the longer side is brought down to `maxSide` pixels, and a JPEG or WebP is
 * re-encoded at `quality`. A PNG keeps its format (it may carry transparency). The camera's rotation note (EXIF
 * orientation) is applied while decoding, so a re-encoded picture stands upright.
 *
 * A HEIC or HEIF photo (an iPhone's camera format, which services rarely accept) is always re-encoded as a JPEG,
 * whatever its size. Safari decodes it natively; a browser that cannot (Chrome and Firefox on most systems) leaves
 * the file as it came, so `isHeic` lets the caller say so. A picture already within the bound, a file that is not
 * one of these types, or a browser that cannot decode it is sent as it came.
 */
export interface ResizeOptions {
  /** The longest side kept, in pixels (default 1600). */
  maxSide?: number;
  /** JPEG and WebP quality, 0 to 1 (default 0.82). */
  quality?: number;
  /** Encode the picture again even when its sides are within the bound, to make the file lighter. */
  reencode?: boolean;
}

const RESIZED = new Set(["image/jpeg", "image/png", "image/webp"]);
const HEIC_TYPES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

/** Whether a file is a HEIC or HEIF photo, by its type or, when the browser names none, by its extension. */
export function isHeic(file: Pick<File, "type" | "name">): boolean {
  const type = file.type.toLowerCase();
  if (HEIC_TYPES.has(type)) return true;
  return (type === "" || type === "application/octet-stream") && /\.(heic|heif)$/i.test(file.name);
}

/** The size a picture of `width` × `height` is drawn at, its longer side at most `maxSide`. */
export function fitWithin(width: number, height: number, maxSide: number) {
  const longer = Math.max(width, height);
  if (longer <= maxSide || longer === 0) return { width, height, scaled: false };
  const k = maxSide / longer;
  return {
    width: Math.max(1, Math.round(width * k)),
    height: Math.max(1, Math.round(height * k)),
    scaled: true,
  };
}

/** A picture ready to be drawn: its size, the drawable and how to let go of it. */
interface Decoded {
  width: number;
  height: number;
  source: CanvasImageSource;
  release: () => void;
}

/** Decodes a file with the rotation note applied; null when the browser cannot read it. */
async function decode(file: File, viaImage: boolean): Promise<Decoded | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap,
        release: () => bitmap.close?.(),
      };
    } catch {
      // fall through: some browsers decode an <img> but not a bitmap of this type
    }
  }
  if (!viaImage || typeof URL.createObjectURL !== "function") return null;
  let url = "";
  try {
    url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      source: img,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    if (url) URL.revokeObjectURL(url);
    return null;
  }
}

export async function resizeImage(file: File, options: ResizeOptions = {}): Promise<File> {
  const { maxSide = 1600, quality = 0.82, reencode = false } = options;
  const heic = isHeic(file);
  if (!heic && !RESIZED.has(file.type)) return file;
  if (typeof document === "undefined") return file;
  const picture = await decode(file, heic);
  if (!picture) return file;
  try {
    const size = fitWithin(picture.width, picture.height, maxSide);
    if (!size.scaled && !heic && !reencode) return file;
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(picture.source, 0, 0, size.width, size.height);
    const type = heic ? "image/jpeg" : file.type;
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, type, type === "image/png" ? undefined : quality),
    );
    if (!blob) return file;
    const name = heic ? `${file.name.replace(/\.(heic|heif)$/i, "")}.jpg` : file.name;
    return new File([blob], name, { type: blob.type || type, lastModified: Date.now() });
  } finally {
    picture.release();
  }
}

/**
 * A JPEG, PNG or WebP over `maxBytes` drawn again until it fits: at `maxSide` first, then at smaller sides. Its
 * format is kept. A file within the limit, of another kind, or that still does not fit comes back as it was, for the
 * caller to refuse.
 */
export async function shrinkToFit(
  file: File,
  maxBytes: number,
  { maxSide, quality = 0.85 }: { maxSide: number; quality?: number },
): Promise<File> {
  if (file.size <= maxBytes || !RESIZED.has(file.type)) return file;
  for (const share of [1, 0.75, 0.5]) {
    const out = await resizeImage(file, {
      maxSide: Math.round(maxSide * share),
      quality,
      reencode: true,
    });
    if (out === file) break;
    if (out.size <= maxBytes) return out;
  }
  return file;
}
