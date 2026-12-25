import { notFound } from "@tanstack/react-router";
import type { Permission } from "./rbac";

/**
 * ROUTE GUARDS: keep a deep link out of a screen the caller may not use.
 *
 * Hiding a menu item does not stop a pasted address, so a screen of the product's own guards its route too,
 * in `beforeLoad`. A caller without the permission lands on the not-found screen inside the shell, as if the page
 * did not exist; in a store that does not run the module the same screen says the module is not switched on
 * (`moduleNotFound`). UX only: the server stays the authority
 * and refuses the request whatever the screen shows.
 *
 * ```ts
 * const storeSettingsRoute = createRoute({
 *   getParentRoute: () => protectedRoute,
 *   path: "/settings/store",
 *   component: StoreSettingsPage,
 *   beforeLoad: requirePermission("settings.store.view", "settings"),
 * });
 * ```
 */

/** The part of the router's context a guard reads (`RouterContext.auth`). */
export interface GuardContext {
  auth: {
    can: (permission: Permission) => boolean;
    /** Whether the store runs a module; absent: nothing is filtered by module. */
    runs?: (module?: string) => boolean;
  };
}

/**
 * What the not-found screen is told when a screen exists but the store does not run its module, so it can say
 * "this part is not switched on here" in place of "page not found".
 */
export interface ModuleUnavailable {
  unavailableModule: string;
}

/** The not-found a screen throws for a module the store does not run: it carries the module for the hint. */
export function moduleNotFound(module: string) {
  return notFound({ data: { unavailableModule: module } satisfies ModuleUnavailable });
}

/** The module a not-found was thrown for, or undefined for a plain not-found. */
export function unavailableModuleOf(data: unknown): string | undefined {
  const m = (data as Partial<ModuleUnavailable> | null | undefined)?.unavailableModule;
  return typeof m === "string" && m !== "" ? m : undefined;
}

/** Whether the caller holds `permission` and the store runs `module`; either left out asks nothing. */
export function mayOpen(context: GuardContext, permission?: Permission, module?: string): boolean {
  if (module && context.auth.runs && !context.auth.runs(module)) return false;
  return !permission || context.auth.can(permission);
}

/** Throw the not-found screen unless the caller may open a screen that needs `permission` (and `module`). */
export function assertMayOpen(
  context: GuardContext,
  permission?: Permission,
  module?: string,
): void {
  // A module the store does not run is said first, whatever the caller may do: the hint names the module.
  if (module && context.auth.runs && !context.auth.runs(module)) throw moduleNotFound(module);
  if (!mayOpen(context, permission, module)) throw notFound();
}

/** A `beforeLoad` that sends a caller without `permission` (or whose store lacks `module`) to not-found. */
export function requirePermission(
  permission?: Permission,
  module?: string,
): (args: { context: GuardContext }) => void {
  return ({ context }) => assertMayOpen(context, permission, module);
}
