import { useSyncExternalStore } from "react";

/**
 * When the facts behind the menu's runtime conditions change.
 *
 * A menu item may carry `when`, a condition read at render time (a screen only some installations have). The
 * condition is a plain function, so nothing tells the shell when its answer changes: a product that learns
 * something new (a server answered) calls `refreshMenuConditions`, and every part of the shell that lists
 * items draws again and reads the conditions afresh. A menu derived from the groups is also built again, so a
 * group whose `names` is a getter (an order that follows a fact the product learns at run time) is read afresh.
 */

let version = 0;
const listeners = new Set<() => void>();

/** Ask every part of the shell that lists menu items to read their conditions again. */
export function refreshMenuConditions(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** How many times the conditions were refreshed; a derived menu built under an older count is built again. */
export const menuConditionsVersion = (): number => version;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const read = (): number => version;

/** Draw again whenever the menu's conditions are refreshed. Returns a number that changes each time. */
export function useMenuConditions(): number {
  return useSyncExternalStore(subscribe, read, read);
}
