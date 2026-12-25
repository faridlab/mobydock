/**
 * Live numbers beside sidebar items: a product says which menu item counts what (orders waiting, chats
 * unanswered) by giving, per item key, a React hook that answers the number. The sidebar calls the hook while
 * the item is on screen and shows nothing when it answers zero or nothing, so a quiet list stays quiet.
 */
export type CountHook = () => number | undefined;

let counts: Record<string, CountHook> = {};

/** The count hooks, by menu item key (a resource name or a screen's key). */
export function setMenuCounts(map: Record<string, CountHook>): void {
  counts = map;
}

/** The count hook of a menu item, if the product gave one. */
export const countHookOf = (key: string): CountHook | undefined => counts[key];

/** How a count reads: as is up to 99, then "99+". */
export const countLabel = (n: number): string => (n > 99 ? "99+" : String(n));
