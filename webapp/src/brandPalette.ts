/**
 * The product's brand palette for Mantine's base theme, in one place. A fresh clone keeps the skeleton's default; to
 * recolour it, call `setBrandPalette` here with ten shades, lightest first and the primary at index 6:
 *
 *   import { setBrandPalette } from "@/components/theme/brandPalette";
 *   setBrandPalette(["#eef1fa", …, "#1a2554"]);
 *
 * `main.tsx` imports this file before the theme is built, which is why the call lives here and never in `theme.ts`
 * (the skeleton's, upstream of every clone). Colours of the screens themselves come from the design tokens
 * (`tokens.css`), not from this.
 */
export {};
