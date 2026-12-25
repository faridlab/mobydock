/**
 * Field names that hold an IMAGE asset — drives the upload widget (`domainFieldInputs`), the list-cell
 * thumbnail (`columns`) and the cell's upload dialog (`editability`). Requires an explicit image/url suffix so
 * it never hijacks a bare string column named `cover`/`logo`/`image`. Kept free of React so the pure policy
 * modules can read it.
 */
export const IMAGE_FIELD_RE =
  /(photo|image|avatar|logo|banner|thumbnail|picture|cover)_url$|_(image|photo|avatar|logo|thumbnail)$/i;

export const isImageField = (name: string): boolean => IMAGE_FIELD_RE.test(name);
