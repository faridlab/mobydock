import type { ComponentType } from "react";

/**
 * The screen the workspace opens on at `/`. The skeleton draws one card per app (`AppsHomePage`); a product whose
 * home is something else (what waits for the person, a dashboard of its own) names it here and the card page is
 * not drawn. A screen the product loads lazily goes in as it is: it is rendered as a component.
 */
let home: ComponentType | null = null;

/** Name the screen `/` opens, or `null` to go back to the apps page. */
export function setHomeScreen(screen: ComponentType | null): void {
  home = screen;
}

/** The product's home screen; `null` while it named none. */
export const homeScreen = (): ComponentType | null => home;
