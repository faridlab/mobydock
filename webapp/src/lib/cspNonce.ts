/**
 * The per-response nonce a host sends with a strict style policy (`style-src 'self' 'nonce-…'`), or undefined when
 * the page was served without one.
 *
 * The host writes the nonce into the page as `<meta property="csp-nonce" nonce="…">` (Vite writes that tag itself
 * when `html.cspNonce` is set, and the host swaps its placeholder for a fresh value on every response). A browser
 * hides the `nonce` attribute from `getAttribute` once the page is parsed, so it is read from the element's `nonce`
 * property. Every `<style>` element the app or a library adds at run time must carry this value, or a strict policy
 * blocks it.
 */
export function readCspNonce(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const tag = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]');
  const value = tag?.nonce || tag?.getAttribute("nonce") || "";
  // An unreplaced build placeholder is no nonce at all.
  return value && !value.startsWith("__") ? value : undefined;
}

/** Read once: the page's nonce does not change while it is open. */
export const CSP_NONCE: string | undefined = readCspNonce();

// `react-remove-scroll`, which Mantine's modals, drawers, spotlight and menus use to lock the page's scroll, adds a
// `<style>` element and takes its nonce from `get-nonce`, which reads the bundler's global `__webpack_nonce__` (the
// convention every bundler and these libraries share). Without it that one element carries no nonce and a strict
// policy blocks it, so the first overlay opened would lose its scroll lock.
if (CSP_NONCE) (globalThis as { __webpack_nonce__?: string }).__webpack_nonce__ = CSP_NONCE;
