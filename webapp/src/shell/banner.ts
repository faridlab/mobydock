import type { ComponentType } from "react";

/**
 * A band over every screen of the shell, in the flow above the screen and kept in view while it scrolls: a product
 * whose person must hear something on every page (a lock on what they may do until a step is done) names it here. It
 * draws nothing when it has nothing to say, and is not drawn on the sign-in pages, which are outside the shell.
 */
let banner: ComponentType | null = null;

/** Name the band the shell draws over the screen, or `null` for none. */
export function setShellBanner(component: ComponentType | null): void {
  banner = component;
}

/** The product's band; `null` while it named none. */
export const shellBanner = (): ComponentType | null => banner;
