import { callerHolds } from "@/auth/callerGrants";
import type { Permission } from "@/auth/rbac";
import type { AnyResourceDescriptor } from "./types";

/**
 * WHICH FIELDS THE CALLER MAY READ, per the schema's own field permissions.
 *
 * The generator emits `<entity>FieldPermissions` — the fields a permission
 * gates (`employee:read_confidential` on an employee's salary, mobile, birth
 * date). The service redacts each to `null` for a caller without the
 * permission and refuses a write that names one, so the webapp's job is
 * honesty, not security: never OFFER such a field — no list column, no form
 * input, no inline or bulk edit, no record-sheet row. The caller would only
 * ever read a null the server put there.
 *
 * Pure module state, read through the session-grants mirror in
 * `src/auth/callerGrants.ts`, so the deep builders (columns, sections,
 * editability, the list plan) can ask without a context or a prop thread.
 */

/** The permission that gates `field`, when the schema gates it at all. */
export function fieldPermissionOf(d: AnyResourceDescriptor, field: string): Permission | undefined {
  const p = d.fieldPermissions?.[field];
  return p === undefined ? undefined : (p as Permission);
}

/** Whether the session's caller may read `field` of `d` — ungated fields: yes. */
export function callerCanRead(d: AnyResourceDescriptor, field: string): boolean {
  const p = fieldPermissionOf(d, field);
  return p === undefined || callerHolds(p);
}

/**
 * The fields of `d` this caller cannot read. Everything that builds a surface
 * of fields drops these first; an empty set (no gating, or a caller who holds
 * everything) is the common case by far.
 */
export function unreadableFields(d: AnyResourceDescriptor): ReadonlySet<string> {
  const out = new Set<string>();
  for (const field of Object.keys(d.fieldPermissions ?? {})) {
    if (!callerCanRead(d, field)) out.add(field);
  }
  return out;
}
