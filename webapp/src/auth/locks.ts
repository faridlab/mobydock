import { useAuth } from "@/auth/AuthProvider";
import type { Permission } from "@/auth/rbac";

/**
 * Whether the caller lacks any of the permissions: the one test behind a locked control and a locked menu item,
 * so a screen and its menu entry cannot disagree. Pure; `can` is the session's own (`useAuth().can`).
 *
 * ```ts
 * { key: "refunds", label: "Refunds", locked: () => lacks(can, "order.refund") }
 * ```
 */
export function lacks(
  can: (permission: Permission) => boolean,
  ...permissions: Permission[]
): boolean {
  return permissions.some((permission) => !can(permission));
}

/**
 * `lacks` for a screen: true while the signed-in caller misses any of the permissions. Feed it to
 * `<Locked locked={…}>` to keep a control in place, locked, instead of hiding it.
 */
export function useLacks(...permissions: Permission[]): boolean {
  const { can } = useAuth();
  return lacks(can, ...permissions);
}
