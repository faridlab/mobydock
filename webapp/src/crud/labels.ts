import { humanize } from "@/crud/introspect";
import { getResource } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";
import { getLocale, type Locale } from "@/lib/i18n/core";
import { givenLabel } from "@/lib/i18n/labelStore";
import { useLocale } from "@/lib/i18n/react";
import { singularOf } from "@/lib/words";
import { appOfKey, findItem } from "@/menu";

/**
 * One name per screen.
 *
 * A resource is named in many places: the sidebar, the search palette, the page title, the "New …" button, the
 * search box, the empty list, the record panel. They all read the name from here, so a rename given once shows
 * the same everywhere instead of reaching the sidebar alone.
 *
 * The name is settled in this order, first match wins:
 *
 * 1. the product's name for it in the current language (`setResourceLabels`);
 * 2. the product's menu: the item's `label` (and `singular`), from `setMenu` or a menu-group rename;
 * 3. the schema's own singular and plural.
 *
 * The same lookup serves a screen of the product's own (a menu item with `to`), keyed by its menu key.
 */

export interface ResourceLabels {
  /** One record: "New {singular}". */
  singular: string;
  /** Many records: the page title, "Search {plural}…", "No {plural} yet." */
  plural: string;
  /** The sidebar's and the palette's wording; the plural unless the product words the menu apart. */
  menu: string;
  /** What the search box says in place of "Search {plural}…", when the product words it. */
  search?: string;
}

export { type LabelOverride, resetResourceLabels, setResourceLabels } from "@/lib/i18n/labelStore";

/** The menu entry that names a key: in the app that owns it. */
function menuItemOf(key: string) {
  const app = appOfKey(key);
  return app ? findItem(app.id, key) : undefined;
}

/**
 * The names of a resource or screen in `locale` (the current language by default), by its key or by its
 * descriptor. A descriptor also serves when it was never registered (a screen built around one of its own).
 */
export function resourceLabels(
  of: string | Pick<AnyResourceDescriptor, "name" | "label">,
  locale: Locale = getLocale(),
): ResourceLabels {
  const key = typeof of === "string" ? of : of.name;
  const given = givenLabel(locale, key);
  if (given) {
    return {
      singular: given.singular,
      plural: given.plural,
      menu: given.menu ?? given.plural,
      search: given.search,
    };
  }

  const d = getResource(key) ?? (typeof of === "string" ? undefined : of);
  const item = menuItemOf(key);
  const schemaPlural = d?.label.plural ?? humanize(key);
  const schemaSingular = d?.label.singular ?? schemaPlural;

  if (item && item.label !== schemaPlural) {
    return {
      singular: item.singular ?? (locale === "en" ? singularOf(item.label) : item.label),
      plural: item.label,
      menu: item.label,
    };
  }
  return { singular: item?.singular ?? schemaSingular, plural: schemaPlural, menu: schemaPlural };
}

/** `resourceLabels` for a component: re-read when the language changes. */
export function useResourceLabels(key: string): ResourceLabels {
  return resourceLabels(key, useLocale());
}

/**
 * A menu entry's wording in `locale`: the product's name for it in that language, else the menu's own label.
 * The sidebar, the pinned rows and the phone bar read it, so a screen is named there as everywhere else.
 */
export function menuLabel(
  item: { key: string; label: string },
  locale: Locale = getLocale(),
): string {
  const given = givenLabel(locale, item.key);
  return given?.menu ?? given?.plural ?? item.label;
}

/** `menuLabel` for a component: re-read when the language changes. */
export function useMenuLabel(item: { key: string; label: string }): string {
  return menuLabel(item, useLocale());
}
