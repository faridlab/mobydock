import { Node } from "@tiptap/react";

/**
 * A picture in a rich text, kept as the `<img>` it was written as: its address, its words for a reader who cannot see
 * it (`alt`), its title and its own style (only the width it was given, see `safeImageStyle`), each written back only
 * when it was there, so a stored page reads back unchanged. It sits in a line like a word, alone in its paragraph or beside text, and it can be
 * selected, dragged to another place, and removed like a character.
 */
export const RichTextImage = Node.create({
  name: "image",
  inline: true,
  group: "inline",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    const kept = (name: string) => ({
      default: null,
      parseHTML: (el: HTMLElement) => el.getAttribute(name),
      renderHTML: (attrs: Record<string, unknown>) =>
        attrs[name] == null ? {} : { [name]: attrs[name] },
    });
    return {
      src: kept("src"),
      alt: kept("alt"),
      title: kept("title"),
      style: {
        default: null,
        parseHTML: (el: HTMLElement) => safeImageStyle(el.getAttribute("style")),
        renderHTML: (attrs: Record<string, unknown>) =>
          attrs.style == null ? {} : { style: safeImageStyle(String(attrs.style)) },
      },
    };
  },
  parseHTML() {
    return [{ tag: "img[src]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["img", HTMLAttributes];
  },
});

/** The style a newly placed picture is given: never wider than the text it sits in. */
export const NEW_IMAGE_STYLE = "max-width: 100%;";

/** The width a picture's style gives it, in percent of the text's width; null when it has none of its own. */
export function imageWidthOf(style: string | null | undefined): number | null {
  const m = /(?:^|;)\s*width:\s*(\d+(?:\.\d+)?)%/i.exec(style ?? "");
  return m ? Number(m[1]) : null;
}

/**
 * The style a picture is allowed to keep from a text written elsewhere (a paste, a stored page): its width in percent of
 * the text, and the rule that it is never wider than the text. Every other rule (a position, a background that loads
 * an address, a filter) is dropped, so a pasted picture cannot restyle the page around it. Null when it had no style.
 */
export function safeImageStyle(style: string | null | undefined): string | null {
  if (style == null || !style.trim()) return null;
  const width = imageWidthOf(style);
  return width !== null && width > 0 && width <= 100
    ? styleWithWidth(undefined, width)
    : NEW_IMAGE_STYLE;
}

/** A picture's style with its width set to `percent` of the text (null: its own size); no other rule is kept. */
export function styleWithWidth(_style: string | null | undefined, percent: number | null): string {
  return percent === null ? NEW_IMAGE_STYLE : `width: ${percent}%; ${NEW_IMAGE_STYLE}`;
}

/**
 * Pasted HTML with its pictures that a reader could not open taken out: one held in the clipboard itself (`data:`), on
 * the writer's own disk (`file:`) or in their browser only (`blob:`). A picture pasted as a file is stored instead.
 */
export function withReachableImages(html: string): string {
  if (!/<img/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  let dropped = false;
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    if (!/^https?:\/\//i.test(img.getAttribute("src") ?? "")) {
      img.remove();
      dropped = true;
    }
  }
  return dropped ? doc.body.innerHTML : html;
}

/** Whether pasted HTML holds a picture inside itself (`data:`), which is stored as a file before it is placed. */
export function hasHeldImages(html: string): boolean {
  return /<img[^>]+src\s*=\s*["']?\s*data:image\//i.test(html);
}

/** A picture held in a `data:` address (PNG, JPEG, WebP or GIF), as a file to store; null for anything else. */
export function fileFromDataUrl(src: string, name: string): File | null {
  const m = /^data:(image\/(png|jpe?g|webp|gif));base64,([a-z0-9+/=\s]+)$/i.exec(src.trim());
  if (!m) return null;
  const bytes = Uint8Array.from(atob(m[3].replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const kind = m[2].toLowerCase();
  return new File([bytes], `${name}.${kind === "jpeg" ? "jpg" : kind}`, {
    type: m[1].toLowerCase(),
  });
}

/**
 * Pasted HTML with each picture it holds inside itself stored as a file and pointed at by its address, so the text
 * keeps a plain `<img src="https://…">` and never the picture's bytes. A picture that cannot be stored is left out and
 * counted; one no reader could open (`file:`, `blob:`) is left out as well.
 */
export async function storeHeldImages(
  html: string,
  store: (file: File) => Promise<string>,
  /** The name each stored file starts with (a number and the extension follow). */
  fileName = "pasted-image",
): Promise<{ html: string; failed: number }> {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let failed = 0;
  let n = 0;
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const file = fileFromDataUrl(img.getAttribute("src") ?? "", `${fileName}-${++n}`);
    if (!file) continue;
    try {
      img.setAttribute("src", await store(file));
      img.setAttribute("style", safeImageStyle(img.getAttribute("style")) ?? NEW_IMAGE_STYLE);
    } catch {
      img.remove();
      failed++;
    }
  }
  return { html: withReachableImages(doc.body.innerHTML), failed };
}
