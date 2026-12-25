import { t } from "@/lib/i18n/core";

/**
 * The product's mark: the tile at the top of the icon rail, which leads home. A product gives the square
 * image of its own logo; without one the tile shows a house. It is the product's, not the workspace's: the
 * workspace's own name and mark head the sidebar beside it.
 */
export interface ProductMark {
  /** What the tile is called to a screen reader and in its tooltip. */
  label: string;
  /** A square image, served from the app's own origin. */
  src?: string;
  /** A square image for the dark look, for a logo that does not read on a dark tile; without one, `src` is used. */
  darkSrc?: string;
  /**
   * The product's wide logo (name and symbol side by side), which heads the labelled sidebar of the
   * `sidebar-header` layout. Without one that sidebar shows the square image and the label.
   */
  wordmark?: string;
  /** The wide logo for the dark look; without one, `wordmark` is used. */
  darkWordmark?: string;
}

// Without one from the product, the tile is called "Home" in the current language.
let mark: ProductMark | null = null;

export function setProductMark(next: ProductMark): void {
  mark = next;
}

export const productMark = (): ProductMark => mark ?? { label: t("common.home") };

/**
 * The entry at the top of every sidebar that leads to the home screen, named as the product calls it ("Dashboard",
 * "Overview"). Always there, so the way home never depends on which app is open.
 */
export interface HomeEntry {
  label: string;
}

// Without one from the product, the entry is called "Home" in the current language.
let home: HomeEntry | null = null;

export function setHomeEntry(next: HomeEntry): void {
  home = next;
}

export const homeEntry = (): HomeEntry => home ?? { label: t("common.home") };

/**
 * What the home screen's sidebar calls each group of apps (the `railGroup` they share on the rail): "sell" →
 * "Selling". A group with no name here is headed by its key.
 */
let groupNames: Record<string, string> = {};

export function setAppGroupNames(names: Record<string, string>): void {
  groupNames = names;
}

export const appGroupName = (group: string): string => groupNames[group] ?? group;
