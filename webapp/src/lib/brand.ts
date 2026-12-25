import { create } from "zustand";
import { APP_NAME } from "@/lib/config";

/**
 * Whose admin this is: a name, a wide logo for the sign-in screen and a square icon for the
 * shell and the browser tab.
 *
 * A host that serves one build for many owners (a store platform, a white-label product) writes
 * the owner's brand into the page it serves, so staff see their own name before signing in and
 * the build itself stays the same:
 *
 *   <meta name="app-brand" content='{"name":"Toko Maju","subtitle":"Tools","logo":"/l.png","icon":"/i.png"}'>
 *
 * Without the tag (the dev server, a single-tenant deployment) the admin carries `APP_NAME` and
 * no images. A malformed tag costs only the brand, never the page.
 */
export interface Brand {
  name: string;
  /** A short second line under the name in the shell (what kind of workspace it is); empty when there is none. */
  subtitle: string;
  /** Wide logo for the sign-in screen; empty when there is none, and the screen then shows the icon and the name. */
  logo: string;
  /** Square mark for the shell and the tab; empty when there is none. */
  icon: string;
}

const TAG = 'meta[name="app-brand"]';

/** The brand the page was served with. */
export function fromPage(doc: Document = document): Brand {
  let tag: {
    name?: string;
    subtitle?: string | null;
    logo?: string | null;
    icon?: string | null;
  } = {};
  try {
    tag = JSON.parse(doc.querySelector<HTMLMetaElement>(TAG)?.content ?? "{}");
  } catch {
    // keep the defaults
  }
  return {
    name: tag.name || APP_NAME,
    subtitle: typeof tag.subtitle === "string" ? tag.subtitle.trim() : "",
    // The icon never stands in for the logo: it would leave the sign-in page without the owner's name.
    logo: tag.logo || "",
    icon: tag.icon || tag.logo || "",
  };
}

/** The letter an owner without a picture wears: the first letter or digit of the name, else its first character. */
export function initialOf(name: string): string {
  const trimmed = name.trim();
  // `Array.from` and the Unicode pattern keep a character outside the basic plane (an emoji) whole.
  return (trimmed.match(/[\p{L}\p{N}]/u)?.[0] ?? Array.from(trimmed)[0] ?? "?").toUpperCase();
}

export const useBrand = create<Brand>(() => fromPage());

/** Put the brand on the tab: its title and, when it has one, its icon. */
export function applyBrand(brand: Brand = useBrand.getState(), doc: Document = document): void {
  doc.title = brand.name;
  if (!brand.icon) return;
  let link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = doc.createElement("link");
    link.rel = "icon";
    doc.head.appendChild(link);
  }
  link.href = brand.icon;
}

/** After the owner's profile changes, so the shell follows without a reload. A subtitle not given is kept. */
export function rebrand(next: {
  name?: string;
  subtitle?: string | null;
  logo?: string | null;
  icon?: string | null;
}): void {
  const current = useBrand.getState();
  const brand: Brand = {
    name: next.name || APP_NAME,
    subtitle: next.subtitle === undefined ? current.subtitle : (next.subtitle ?? "").trim(),
    logo: next.logo || "",
    // An owner with no picture of their own keeps the icon the page was given (a host may have drawn one),
    // unless that was the logo just removed: then the initial shows until the page is loaded again.
    icon: next.icon || next.logo || (current.logo ? "" : current.icon),
  };
  useBrand.setState(brand);
  applyBrand(brand);
}
