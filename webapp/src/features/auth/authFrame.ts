import type { ComponentType } from "react";

/**
 * How the signed-out pages (sign in, register, verify the email, forgot the password) are framed.
 *
 * By default each is one card on the app's ground, under the workspace's logo. A product whose design gives these
 * pages a panel of its own beside the form (a brand illustration, a line about who the panel is for) names it with
 * `setAuthAside`: the page then splits in two, the product's panel on the left and the form on the plain surface on
 * the right, without a card around it. On a narrow screen the panel steps aside and the logo returns over the form.
 *
 * ```ts
 * setAuthAside(BrandPanel);
 * ```
 */
let aside: ComponentType | null = null;

/** Give the signed-out pages a panel beside the form, or `null` for the single card again. */
export function setAuthAside(panel: ComponentType | null): void {
  aside = panel;
}

/** The panel the product gave, if any. */
export const authAside = (): ComponentType | null => aside;
