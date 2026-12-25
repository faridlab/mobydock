import type { RecordPictureSpec } from "@/data/types";
import type { RecordIdentity } from "./types";

/**
 * The fields a resource's own title and subtitle read, so the list does not print them a second time as
 * columns (a withdrawal titled by its affiliate's name, with an Affiliate column beside it).
 *
 * `identity.fields` says it outright. Without it, the two functions are called once on a record that
 * notes every field they touch and answers nothing, which finds what a plain function reads
 * (`row.code`, `row.customer?.name`) though not a field read only behind a condition that is never met.
 */
export function identityFields(identity: RecordIdentity | undefined): string[] {
  if (!identity) return [];
  if (identity.fields) return [...identity.fields];
  const read = new Set<string>();
  const probe = new Proxy(
    {},
    {
      get(_, key) {
        if (typeof key === "string") read.add(key);
        return undefined;
      },
      has(_, key) {
        if (typeof key === "string") read.add(key);
        return false;
      },
    },
  ) as Record<string, unknown>;
  for (const fn of [identity.title, identity.subtitle, identity.tag]) {
    if (!fn) continue;
    try {
      fn(probe);
    } catch {
      // A function that expects a full record may throw on an empty one; what it read so far counts.
    }
  }
  return [...read];
}

/** A picture's address, when the function gave one; anything else is "no photo". */
function address(
  fn: ((row: Record<string, unknown>) => unknown) | undefined,
  row: Record<string, unknown>,
) {
  if (!fn) return null;
  try {
    const v = fn(row);
    return typeof v === "string" && v.trim() ? v : null;
  } catch {
    return null;
  }
}

/**
 * What a record is pictured by, from its resource's `identity`: an avatar for a person, a photo tile for
 * a resource that names an image (null when this record has none), nothing for one that names neither.
 */
export function pictureOf(
  identity: RecordIdentity | undefined,
  row: Record<string, unknown>,
): RecordPictureSpec | undefined {
  if (!identity) return undefined;
  if (identity.avatar) {
    return {
      kind: "avatar",
      src: identity.avatar === true ? null : address(identity.avatar, row),
    };
  }
  if (identity.image) {
    return {
      kind: "image",
      src: address(identity.image, row),
      shape: identity.imageShape ?? "square",
    };
  }
  return undefined;
}
