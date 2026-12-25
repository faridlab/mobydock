import type { ComponentType } from "react";

/**
 * The menu a product gives the engine.
 *
 * The engine renders every resource generically, but a few places need to know
 * where a resource lives in the product's navigation: a record link must name the
 * app it opens under, a relation tab must not point at a screen that is not
 * mounted, a reference cell wants the label the sidebar uses. Those answers come
 * from this shape, supplied by the product through `setMenu` — never from a
 * product-typed import inside the engine.
 *
 * Without a product menu the skeleton derives one from its rule-based groups
 * (`derive.ts`), so a fresh clone works with no menu authored at all.
 */

/** A single navigable screen. `key` is the CRUD registry key it opens. */
export interface MenuItem {
  /** The CRUD registry key it opens, or, for a screen of the product's own, a unique id for it. */
  key: string;
  /**
   * Sidebar wording, sentence case, the plural a person would say. For a resource it is also the name every
   * other screen uses for it (title, search, palette, create button), through `crud/labels.ts`.
   */
  label: string;
  /**
   * The one-record form of `label`, for "New …" and other singular wording. Without it the singular is read off
   * `label` when that differs from the schema's own plural, and is the schema's singular otherwise.
   */
  singular?: string;
  /**
   * A screen the product wrote itself, with no resource behind it (a settings form, a report): the path it
   * opens. Without it the item opens the list of the resource `key` names, at `/<app>/<key>`.
   */
  to?: string;
  /**
   * The permission needed to see a screen item. A resource item is seen with its resource's read permission
   * and needs none here; the server stays the authority either way.
   */
  permission?: string;
  /** The sidebar icon of a screen item; a resource item has its resource's icon. */
  icon?: ComponentType<{ size?: number | string }>;
  /**
   * The module a screen item of the product's own belongs to. The screen is hidden when the
   * store's session names the modules it runs and this one is not among them. A resource item takes its module
   * from its resource, and needs none here. Absent: never hidden for that reason.
   */
  module?: string;
  /**
   * Shown only while this answers true, read each time the menu is drawn: a screen that only some
   * installations have (a plan page where the server has plans). Call `refreshMenuConditions` when the facts
   * it reads change, so the shell draws again. Absent: always shown (permissions still apply).
   */
  when?: () => boolean;
  /**
   * Whether the caller may not open this screen, read each time the menu is drawn. A locked item is still listed (the
   * sidebar, the palette, the drawer) but marked as locked, and opening it leads to its address as usual: the
   * product's own route says what is missing. Unlike `when`, it never hides the item. Absent: never locked.
   */
  locked?: () => boolean;
}

/**
 * What kind of thing a section holds, and so whether it starts open.
 *
 * - `work`     — the documents and registers of the job. Open.
 * - `details`  — rows belonging to one parent record, reachable from its tabs. Collapsed.
 * - `setup`    — the app's own configuration and master data. Collapsed.
 * - `advanced` — line items, junctions, caches, logs. Collapsed.
 *
 * Omitted means `work`.
 */
export type SectionKind = "work" | "details" | "setup" | "advanced";

/** A titled run of screens inside an app. */
export interface MenuSection {
  label: string;
  kind?: SectionKind;
  /** One line under the heading, shown while the section is collapsed. */
  hint?: string;
  items: MenuItem[];
}

/** A top-level app: one button on the rail, one sidebar. */
export interface MenuApp {
  /** URL segment: the app root. */
  id: string;
  name: string;
  /** Short mark for the icon rail. */
  short?: string;
  /** The rail icon; the rail shows a generic grid icon when an app has none. */
  icon?: ComponentType<{ size?: number | string }>;
  /**
   * Where its rail button sits: with the apps (the default), or at the rail's foot between the inbox and the
   * person, as a settings app does.
   */
  rail?: "foot";
  /**
   * The function it belongs to on the rail ('sell', 'people'...): a thin line separates apps of one function
   * from the next. Apps without one sit together.
   */
  railGroup?: string;
  /** One line under the name on an overview screen. */
  blurb?: string;
  /** The shelf it is browsed under; a key of `MenuDefinition.categories`. */
  category?: string;
  /** On for a new installation. */
  preset?: boolean;
  /**
   * What opening the app shows: its overview (the default, when the product gave one with `setAppOverviews`), or
   * `first-item`, the first screen the person may see, even when an overview exists. An app with no overview
   * always opens its first screen.
   */
  landing?: "overview" | "first-item";
  sections: MenuSection[];
}

/** A browsing shelf for apps. It has no URL and no screens of its own. */
export interface MenuCategory {
  id: string;
  name: string;
  blurb?: string;
}

export interface MenuDefinition {
  apps: MenuApp[];
  categories?: MenuCategory[];
  /**
   * Resource keys the product does not mount a screen for, each with the reason.
   * Relation tabs and links skip them. A menu entry never names one of these.
   */
  unmounted?: Record<string, string>;
}
