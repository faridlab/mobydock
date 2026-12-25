import type { Permission } from "./rbac";

/**
 * Permissions from a list of allowed actions.
 *
 * Some services answer "what may this person do here" as the names of the acts they allow (`reply_review`,
 * `refund_order`), not as `entity:action` permissions. A product says once how each name reads as the skeleton's
 * permissions, and every gate (`can()`, `callerHolds()`, a menu item's `permission`, `useLacks`) then answers from
 * them:
 *
 * ```ts
 * setActionPermissions({
 *   reply_review: "review:update",
 *   refund_order: ["order:refund", "payment:create"],
 * });
 * // or a function, for a naming rule: "orders.refund" -> "orders:refund"
 * setActionPermissions((actions) => actions.map((a) => a.replace(".", ":")));
 * ```
 *
 * Without a mapping, each action name is a permission as it is written, so `can("reply_review")` holds when the
 * service allowed `reply_review`. An action the mapping does not name is kept as written too, so a gate written
 * with the service's own name still works.
 *
 * UX only: the service stays the authority over every act.
 */
export type ActionPermissions =
  | Readonly<Record<string, Permission | readonly Permission[]>>
  | ((actions: readonly string[]) => readonly Permission[]);

let mapping: ActionPermissions | null = null;

/** Say how allowed action names read as permissions; `null` goes back to taking each name as written. */
export function setActionPermissions(next: ActionPermissions | null): void {
  mapping = next;
}

/** The permissions a list of allowed actions grants, under the product's mapping. Pure apart from the mapping. */
export function permissionsFromActions(
  actions: readonly string[],
  using: ActionPermissions | null = mapping,
): string[] {
  if (typeof using === "function") return [...new Set(using(actions).map(String))];
  const out = new Set<string>();
  for (const action of actions) {
    const mapped = using?.[action];
    if (mapped === undefined) out.add(action);
    else for (const p of typeof mapped === "string" ? [mapped] : mapped) out.add(String(p));
  }
  return [...out];
}

/**
 * One permission list from what a service answered: its `entity:action` permissions and its allowed actions, mapped.
 * Absent when it sent neither, which `holdsPermission` reads as "the service does not say" (never `[]`, which reads
 * as "holds nothing").
 */
export function grantedPermissions(
  permissions: readonly string[] | undefined,
  actions: readonly string[] | undefined,
): string[] | undefined {
  if (permissions === undefined && actions === undefined) return undefined;
  return [...new Set([...(permissions ?? []), ...permissionsFromActions(actions ?? [])])];
}
