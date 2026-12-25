/**
 * How the app's addresses are written: `browser` (`/orders/12`, the default) or `hash` (`/#/orders/12`).
 *
 * A host that answers only its root, with no fallback from every path to `index.html`, serves a browser-history
 * app's deep links and reloads as 404s; hash addresses never leave the page, so any static host serves them. A
 * product picks `hash` at configure time, before the router is built.
 */
export type RouterHistoryMode = "browser" | "hash";

let mode: RouterHistoryMode = "browser";

export function setRouterHistory(next: RouterHistoryMode): void {
  mode = next;
}

export function routerHistoryMode(): RouterHistoryMode {
  return mode;
}

/** Back to the default — test seam. */
export function resetRouterHistory(): void {
  mode = "browser";
}

/**
 * The app's own path for an address, whichever way it is written: the hash's path in `hash` mode
 * (`/#/login?x=1` → `/login`), the pathname otherwise.
 */
export function appPathname(loc: Pick<Location, "pathname" | "hash"> = window.location): string {
  if (mode !== "hash") return loc.pathname;
  const path = loc.hash.replace(/^#/, "").split("?")[0];
  return path.startsWith("/") ? path : `/${path}`;
}

/**
 * A plain `href` for one of the app's own paths, written the way the router writes it: `#/orders` in `hash` mode,
 * so a plain link changes the hash instead of asking the host for a path it cannot serve. Any other address
 * (another site, `tel:`, a protocol-relative URL) is left as it is.
 */
export function appHref(href: string): string {
  if (mode !== "hash" || !href.startsWith("/") || href.startsWith("//")) return href;
  return `#${href}`;
}
