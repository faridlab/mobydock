import type { AnyResourceDescriptor } from "./types";

/**
 * Fields that are plumbing rather than data a person reads.
 *
 * Three kinds are kept off the list, the record and the panel unless a resource names them in `rawFields`:
 *
 * - a key (`*_id`) the screen cannot turn into the name of the record it points at. A key that does name a
 *   record (`isLabelled`) is shown as that record's name, so it is not raw;
 * - `version`, the counter the service uses to refuse a stale write;
 * - a morph type (`payable_type` beside `payable_id`), which holds a type key such as `shop.order`.
 *
 * Pure: the caller says which keys it can label, since that differs between the list (its configured
 * includes) and the record (every reference the schema resolves).
 */

/** The counter a service keeps for optimistic locking. */
const VERSION = /^(version|lock_version|row_version)$/;

/** True when `name` is a morph type: `<x>_type` with a `<x>_id` beside it in the same record. */
export function isMorphType(name: string, fields: readonly string[]): boolean {
  const m = name.match(/^(.+)_type$/);
  return !!m && fields.includes(`${m[1]}_id`);
}

/**
 * True when a field should stay out of sight on a generic surface.
 *
 * `fields` are the record's field names (for the morph rule); `isLabelled` says whether a key names a record
 * the surface can show by name.
 */
export function isRawField(
  d: Pick<AnyResourceDescriptor, "rawFields">,
  name: string,
  fields: readonly string[],
  isLabelled: (name: string) => boolean = () => false,
): boolean {
  if (d.rawFields?.includes(name)) return false;
  if (VERSION.test(name)) return true;
  if (isMorphType(name, fields)) return true;
  if (name === "id" || name.endsWith("_id")) return !isLabelled(name);
  return false;
}
