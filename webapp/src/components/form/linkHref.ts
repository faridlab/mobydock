/**
 * The address a link typed into a rich-text field may carry, or null when it may not.
 *
 * Only a web page (`http:`, `https:`) or an email (`mailto:`) is taken: anything else a link could run or open
 * (`javascript:`, `data:`, `file:`, an app's own scheme) is refused. An address typed without a scheme
 * ("example.com/page") is read as a web page on https; one with "@" and no slash as an email.
 */
export function linkHref(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;

  if (/^mailto:/i.test(value)) {
    const address = value.slice("mailto:".length).split("?")[0];
    return /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(decodeSafe(address)) ? value : null;
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(value);
  if (!hasScheme && /^[^@/]+@[^@/]+\.[^@/]+$/.test(value)) return `mailto:${value}`;

  let url: URL;
  try {
    url = new URL(hasScheme ? value : `https://${value.replace(/^\/\//, "")}`);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // A host with a dot, or localhost: "https://foo" alone is almost always a typo.
  if (!url.hostname || !(url.hostname.includes(".") || url.hostname === "localhost")) return null;
  return hasScheme ? value : url.href;
}

function decodeSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
