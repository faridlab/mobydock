import { allResources, getResource } from "@/crud/registry";
import { getLocale, type Locale } from "@/lib/i18n/core";
import { menuConditionsVersion } from "./conditions";
import { deriveMenuFromGroups } from "./derive";
import { appOverview, resetAppOverviews } from "./overview";
import type { MenuApp, MenuCategory, MenuDefinition, MenuItem } from "./types";

/**
 * The product's menu, and the lookups the engine asks of it.
 *
 * A product calls `setMenu` once at startup (before the first render). With none
 * set, the menu is derived from the skeleton's rule-based groups when read, and
 * derived again if the number of registered resources changes. Lookups are
 * indexed once per definition, because list cells ask "which app is this
 * resource in" for every row.
 */

interface Index {
  def: MenuDefinition;
  /** How many resources were registered when a derived default was built; undefined for a supplied menu. */
  derivedFrom?: number;
  /** The conditions version a derived default was built under (see `refreshMenuConditions`). */
  derivedAt?: number;
  /** The language a derived default was worded in: its group and fallback names are read when it is built. */
  derivedIn?: Locale;
  apps: Map<string, MenuApp>;
  appOfKey: Map<string, MenuApp>;
  items: Map<string, MenuItem[]>;
}

let supplied: MenuDefinition | null = null;
let index: Index | null = null;
let account: string | null = null;

/** Give the engine the product's menu. Replaces any earlier one. */
export function setMenu(def: MenuDefinition): void {
  supplied = def;
  index = null;
}

/** Forget the product's menu and any derived one (test seam, and after a registry change). */
export function resetMenu(): void {
  supplied = null;
  index = null;
  account = null;
  resetAppOverviews();
}

/**
 * Tell the engine where the signed-in person's own screen is (a "my account" page of the product's own). The
 * footer of the navigation opens it. Without one, the footer opens the person's record in a resource named
 * `user`, and does nothing when the product has none.
 */
export function setAccountPath(path: string | null): void {
  account = path;
}

/** The path the product gave for the signed-in person's own screen, or null. */
export const accountPath = (): string | null => account;

function build(
  def: MenuDefinition,
  derivedFrom?: number,
  derivedAt?: number,
  derivedIn?: Locale,
): Index {
  const apps = new Map<string, MenuApp>();
  const appOfKey = new Map<string, MenuApp>();
  const items = new Map<string, MenuItem[]>();
  for (const app of def.apps) {
    apps.set(app.id, app);
    const flat = app.sections.flatMap((s) => s.items);
    items.set(app.id, flat);
    // The first app that lists a key owns it, so a resource is in one place.
    for (const item of flat) if (!appOfKey.has(item.key)) appOfKey.set(item.key, app);
  }
  return { def, derivedFrom, derivedAt, derivedIn, apps, appOfKey, items };
}

function current(): Index {
  if (supplied) {
    if (!index) index = build(supplied);
    return index;
  }
  // The derived default reads the resource registry, so it is rebuilt if resources
  // were registered after it was first read, instead of staying empty for good. It is also built again when the
  // menu's conditions were refreshed, so an order a group's `names` getter derives from a run-time fact follows it,
  // and when the language changed, so the names it words itself ("Other") follow a live switch.
  const count = allResources().length;
  const at = menuConditionsVersion();
  const locale = getLocale();
  if (!index || index.derivedFrom !== count || index.derivedAt !== at || index.derivedIn !== locale)
    index = build(deriveMenuFromGroups(), count, at, locale);
  return index;
}

export const menuApps = (): MenuApp[] => current().def.apps;
export const menuCategories = (): MenuCategory[] => current().def.categories ?? [];

export const findApp = (id: string): MenuApp | undefined => current().apps.get(id);

/** Every item of an app, across its sections, in order. */
export const itemsOf = (appId: string): MenuItem[] => current().items.get(appId) ?? [];

/** One menu entry within an app. */
export const findItem = (appId: string, key: string): MenuItem | undefined =>
  itemsOf(appId).find((i) => i.key === key);

/** The app a resource key belongs to, searched across every app. */
export const appOfKey = (key: string): MenuApp | undefined => current().appOfKey.get(key);

/**
 * Whether the caller may see a menu item: a screen item by its own `permission`, a resource item by its
 * resource's read permission. An item that names no permission is shown to everyone. An item whose `when`
 * answers false is hidden from everyone; `when` is read last, only for an item the caller may otherwise open.
 *
 * `runs` answers whether the store runs a module (see `useAuth().runs`): an item whose module (a resource's
 * generated module, or a screen's own `module`) the store does not run is dropped. Left out, nothing is
 * filtered that way.
 */
export function itemVisible(
  item: MenuItem,
  can: (permission: string) => boolean,
  runs?: (module?: string) => boolean,
): boolean {
  const module = item.to !== undefined ? item.module : getResource(item.key)?.module;
  if (runs && !runs(module)) return false;
  const permission =
    item.to !== undefined ? item.permission : getResource(item.key)?.permissions?.read;
  if (permission && !can(permission)) return false;
  // Last, so a condition that asks the server (a plan page) is never read for a caller who may not open it.
  return !item.when || item.when();
}

/** Whether a listed item is locked for the caller: shown, marked, and leading to the product's own refusal. */
export const itemLocked = (item: MenuItem): boolean => item.locked?.() === true;

/** Whether every item of an app the caller may list is locked (and there is at least one). */
export function appLocked(
  app: MenuApp,
  can: (permission: string) => boolean,
  runs?: (module?: string) => boolean,
): boolean {
  const items = app.sections.flatMap((s) => s.items);
  // Asked of every app on every screen: an app where nothing can lock is answered without reading each item's
  // `when`, which may ask the server about a screen nobody has opened.
  if (!items.some((item) => item.locked)) return false;
  const listed = items.filter((item) => itemVisible(item, can, runs));
  return listed.length > 0 && listed.every(itemLocked);
}

/**
 * Where opening an app goes instead of its overview: the first item the caller may see. An app goes there when it
 * lands on its first item (`landing: "first-item"`) or has no overview (`setAppOverviews`), so an app never shows a
 * page that only repeats its sidebar. Undefined for an app that shows its overview, or has nothing to show. A
 * router reads it before the app's page loads and redirects there.
 */
export function landingItem(
  appId: string,
  can: (permission: string) => boolean,
  runs?: (module?: string) => boolean,
): MenuItem | undefined {
  const app = findApp(appId);
  if (!app) return undefined;
  if (app.landing !== "first-item" && appOverview(appId)) return undefined;
  const listed = app.sections
    .flatMap((s) => s.items)
    .filter((item) => itemVisible(item, can, runs));
  // A locked item is listed, but an app opens on one the caller can use whenever there is one.
  return listed.find((item) => !itemLocked(item)) ?? listed[0];
}

/** The reason a resource has no mounted screen, or undefined when it has one. */
export const unmountedReason = (key: string): string | undefined => current().def.unmounted?.[key];

export const isUnmounted = (key: string): boolean => unmountedReason(key) !== undefined;
