import type { MantineColorsTuple } from "@mantine/core";

/**
 * The `brand` palette Mantine's base theme paints with: the colour of a notification, a dialog or the offline banner,
 * which render outside the shell, and of anything that asks for `color="brand"`. Ten shades from lightest to darkest;
 * index 6 is the primary and 7 its hover.
 *
 * A product sets its own with `setBrandPalette`, from a module that `main.tsx` imports before the theme (the clone's
 * `src/brandPalette.ts`), so the skeleton's `theme.ts` is never edited to recolour it.
 */
export const DEFAULT_BRAND_PALETTE: MantineColorsTuple = [
  "#e3fbfb",
  "#d3f1f1",
  "#abe0e1",
  "#7ecfd0",
  "#5bc1c2",
  "#44b8b9",
  "#34b4b5", // primary
  "#229c9d",
  "#0d8b8c",
  "#007879",
];

let palette: MantineColorsTuple = DEFAULT_BRAND_PALETTE;
let built = false;

const SHADE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Give the app its own brand palette: ten colours written "#rrggbb", lightest first, the primary at index 6. It must
 * run before the theme is built (it is built when `theme.ts` is first imported); after that it throws, because a
 * palette set too late would silently change nothing.
 */
export function setBrandPalette(shades: readonly string[]): void {
  if (built) {
    throw new Error(
      "setBrandPalette ran after the theme was built: call it from a module imported before the theme.",
    );
  }
  if (shades.length !== 10 || !shades.every((s) => SHADE.test(s))) {
    throw new Error("A brand palette is ten colours written as #rgb or #rrggbb.");
  }
  palette = [...shades] as unknown as MantineColorsTuple;
}

/** The palette the theme is built with, and the end of the time to change it. Read by `theme.ts` once. */
export function takeBrandPalette(): MantineColorsTuple {
  built = true;
  return palette;
}
