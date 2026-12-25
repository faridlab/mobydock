import { tokenStore } from "@/auth/tokenStore";

/**
 * The resource registry (`src/resources`) with everything its descriptors import (the generated contracts, each
 * resource's config, the screens and inputs a config names) is a chunk of its own, not part of the first load. So is
 * the product's shell setup (`src/shellSetup.ts`: its overviews, menus, search, counts, tab bar and the like, with
 * what they import). The pages a person sees before signing in never read either, so they never wait for them.
 *
 * `loadResources()` fetches both chunks and registers what they hold, once; later calls answer from the same
 * promise. The signed-in shell's route guard awaits it, so every screen under the shell finds the registry full and
 * the setup done, as it did when both were imported at start. A fetch that failed (offline, a lost connection) is
 * tried again by the next call.
 *
 * A page before sign-in that reads something the shell setup registers awaits `loadShellSetup()` alone.
 */
let registry: Promise<unknown> | undefined;
let setup: Promise<unknown> | undefined;

/** Fetches the product's shell setup, once; it runs its registrations when the chunk is evaluated. */
export function loadShellSetup(): Promise<unknown> {
  setup ??= import("@/shellSetup").catch((error: unknown) => {
    setup = undefined;
    throw error;
  });
  return setup;
}

/** Fetches the resource registry and the shell setup, once. */
export function loadResources(): Promise<unknown> {
  registry ??= Promise.all([import("@/resources"), loadShellSetup()]).catch((error: unknown) => {
    registry = undefined;
    throw error;
  });
  return registry;
}

/**
 * Starts the fetch before it is asked for, so the shell does not wait on it: at once for a person whose profile is
 * cached (a returning session; the restore and the fetch run side by side), otherwise when the browser is idle
 * after the first screen, so the sign-in page's own first paint is never held up by it and the screen after
 * signing in finds both chunks already here. A failure is left to the guard, which asks again.
 */
export function warmResources(): void {
  const start = () => void loadResources().catch(() => undefined);
  if (tokenStore.getCachedUser()) {
    start();
    return;
  }
  const idle = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
  if (idle) idle(start);
  else setTimeout(start, 1500);
}
