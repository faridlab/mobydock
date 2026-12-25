/**
 * Where a person who is signed in but no longer belongs to the workspace (they were removed from it) can go to
 * pick another one. The skeleton does not know the product's workspaces, so the product says where, by giving a
 * function that answers the address now (the platform's page of the person's workspaces), or null when there is
 * none. Without one, the screen offers only to sign out.
 */
let target: (() => string | null | undefined) | null = null;

export function setSwitchWorkspaceTarget(resolve: (() => string | null | undefined) | null): void {
  target = resolve;
}

/** The address of the page to switch workspaces at, or null when the product gave none (or it has none now). */
export function switchWorkspaceTarget(): string | null {
  try {
    return target?.() || null;
  } catch {
    return null;
  }
}
