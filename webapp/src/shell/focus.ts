import { accountPath } from "@/menu/registry";

/**
 * A role that sees one screen and nothing else: a person who holds only such roles gets a shell with no sidebar,
 * no rail, no tab bar and no search, just the screen and their account menu, and every address leads to it. It is
 * the frame for a role that does one job from a phone (a courier on the road); the product names the roles and the
 * screen of each once at startup (`setFocusedRoles` in `src/main.tsx`).
 *
 * It is a convenience, never the guard: the service still refuses what a role may not do, and a screen left out
 * of the shell is simply not offered.
 */
export interface FocusedRole {
  /** The one screen the role lives on, as a router path (`/my-deliveries`). */
  path: string;
  /** Also lets the person open their own account screen (`setAccountPath`), from their menu. */
  account?: boolean;
}

let focused: Record<string, FocusedRole> = {};

/** The roles that see one screen, by role name. */
export function setFocusedRoles(next: Record<string, FocusedRole>): void {
  focused = { ...next };
}

/**
 * The screen a person is held to: set when they hold at least one role and every role they hold is a focused one
 * (a person who also holds a working role keeps the whole shell). With several focused roles the first listed wins.
 */
export function focusFor(roles: readonly string[] | undefined): FocusedRole | null {
  if (!roles || roles.length === 0) return null;
  if (!roles.every((role) => role in focused)) return null;
  return focused[roles[0] as string] ?? null;
}

/** Whether `pathname` is the focused screen or inside it. */
export function isFocusedPath(focus: FocusedRole, pathname: string): boolean {
  return pathname === focus.path || pathname.startsWith(`${focus.path}/`);
}

/** The account screen a person with these roles may open beside their one screen, or null. */
export function focusAccountPath(roles: readonly string[] | undefined): string | null {
  return focusFor(roles)?.account ? accountPath() : null;
}

/**
 * Where a person held to `focus` is sent from `pathname`: their screen, or null when they are already on it or on
 * `also`, the account screen they may open too.
 */
export function focusRedirect(
  focus: FocusedRole | null,
  pathname: string,
  also?: string | null,
): string | null {
  if (!focus || isFocusedPath(focus, pathname)) return null;
  return also && isFocusedPath({ path: also }, pathname) ? null : focus.path;
}

/** Back to no focused roles (a test seam). */
export function resetFocusedRoles(): void {
  focused = {};
}
