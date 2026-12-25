/**
 * RBAC types & helpers (backend-driven).
 *
 * PRINCIPLE: the backend is the real AUTHORITY. Front-end RBAC is only for UX
 * (hiding irrelevant buttons/menus). NEVER rely on this for security — every
 * endpoint is still validated on the backend.
 *
 * There is no static role→permission matrix here: roles and permissions come
 * from the authenticated user's profile (see AuthProvider.fetchCurrentUser).
 * `Role` and `Permission` are open string types so any backend taxonomy fits.
 */

/** A role name as returned by the backend (e.g. "admin", "editor"). */
export type Role = string;

/** A permission string, conventionally `resource:action` (e.g. "user:write"). */
export type Permission = `${string}:${string}` | (string & {});

/**
 * Membership check against the user's granted permission set.
 *
 * A grant may be wildcarded the way the backend issues them: `*:*` is the
 * superuser grant and matches everything; `resource:*` matches every action on
 * one resource; `*:action` matches one action across resources. Exact strings
 * still match exactly. Without this, a superuser carrying `*:*` failed every
 * exact lookup — every gate in the UI read as closed for the one account that
 * can do anything, and menus built from `can()` came out empty.
 */
export function hasPermission(granted: ReadonlySet<string>, permission: Permission): boolean {
  if (granted.has(permission)) return true;
  const [wantResource, wantAction] = String(permission).split(":");
  for (const g of granted) {
    // `*` is the superuser grant spelled bare — the framework's grants reader
    // reads it as `*:*`, so an exact-string lookup here would lock the one
    // account that can do anything out of everything.
    if (g === "*:*" || g === "*") return true;
    const [res, act] = g.split(":");
    if (res === "*" ? true : res === wantResource) {
      if (act === "*" || act === wantAction) return true;
    }
  }
  return false;
}

/**
 * Whether a caller holds `permission`, from the grants a session carries.
 *
 * Two readings, told apart by whether the service SENT a permission list:
 *
 * - `permissions` ABSENT (undefined): a service too old to send grants. It does not redact either, so a
 *   caller who still has a role stays permitted, and a caller with no role at all is not.
 * - `permissions` PRESENT, empty or not: the list is the whole answer. An empty list means the caller may
 *   do nothing that is gated, whatever roles they hold: a role that grants nothing hides everything.
 *
 * Every client-side gate (`can()`, `callerHolds()`) asks this one function, so the two cannot drift.
 */
export function holdsPermission(
  roles: readonly Role[],
  permissions: ReadonlySet<string> | undefined,
  permission: Permission,
): boolean {
  if (permissions === undefined) return roles.length > 0;
  return hasPermission(permissions, permission);
}

/**
 * Whether the store runs a module, from the contexts the session carries. Absent
 * (`contexts` undefined: an older service, or a host with no store) filters nothing. A module that names no
 * context is never filtered. Names compare case-insensitively.
 */
export function runsModule(contexts: readonly string[] | undefined, module?: string): boolean {
  if (contexts === undefined || !module) return true;
  const want = module.toLowerCase();
  return contexts.some((c) => c.toLowerCase() === want);
}

/** Title-case a raw role name for display (e.g. "content_editor" → "Content Editor"). */
export function humanizeRole(role: Role): string {
  return role
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}
