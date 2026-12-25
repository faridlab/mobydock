import { callerHolds, callerRuns } from "@/auth/callerGrants";
import type { Permission } from "@/auth/rbac";
import type { AnyResourceDescriptor, ResourcePermissions } from "./types";

/**
 * WHAT THE CALLER MAY DO WITH A RESOURCE, per action.
 *
 * The generated contracts gate each entity by `<entity>:<action>`; `defaultPermissions` spells that out and
 * `buildResources` puts it on every resource that does not name its own. The engine then asks `permissionFor`
 * (the permission an action needs) and `useMay` / `callerMay` (whether the caller holds it) before it draws a
 * button, a row action, a cell editor or a bulk move. UX only: the server remains the authority and answers
 * 403 where it must. An absent permission list from the session keeps everything permitted (see
 * `holdsPermission`), so a service too old to send grants loses nothing.
 */
export type ResourceAction = "read" | "create" | "update" | "delete" | "restore" | "purge";

/** The generated defaults for an entity named in snake_case (`pre_order_batch`). */
export function defaultPermissions(entity: string): ResourcePermissions {
  return {
    read: `${entity}:read`,
    create: `${entity}:create`,
    update: `${entity}:update`,
    delete: `${entity}:delete`,
    restore: `${entity}:restore`,
    purge: `${entity}:purge`,
  };
}

/**
 * The permission `action` needs on a resource, or undefined when it needs none. An action a config names wins;
 * `write` stands in for `create`, `update` and `restore`; `purge` falls back to `delete`.
 */
export function permissionFor(
  d: Pick<AnyResourceDescriptor, "permissions"> | undefined,
  action: ResourceAction,
): Permission | undefined {
  return permissionIn(d?.permissions, action);
}

/** `permissionFor` on a bare permissions object (a row menu, a selection bar). */
export function permissionIn(
  permissions: ResourcePermissions | undefined,
  action: ResourceAction,
): Permission | undefined {
  if (!permissions) return undefined;
  switch (action) {
    case "read":
      return permissions.read;
    case "create":
      return permissions.create ?? permissions.write;
    case "update":
      return permissions.update ?? permissions.write;
    case "delete":
      return permissions.delete;
    case "restore":
      return permissions.restore ?? permissions.write;
    case "purge":
      return permissions.purge ?? permissions.delete;
  }
}

/**
 * Whether the session's caller may `action` on a resource, asked outside React (the field and column builders
 * read the same grants as `useAuth().can`). With no grants the caller may do nothing gated.
 */
export function callerMay(
  d: Pick<AnyResourceDescriptor, "permissions"> | undefined,
  action: ResourceAction,
): boolean {
  const p = permissionFor(d, action);
  return !p || callerHolds(p);
}

/** Whether the caller may read a resource and its store runs the resource's module, outside React. */
export function callerCanRead(
  d: Pick<AnyResourceDescriptor, "permissions" | "module"> | undefined,
): boolean {
  return Boolean(d) && callerMay(d, "read") && callerRuns(d?.module);
}
