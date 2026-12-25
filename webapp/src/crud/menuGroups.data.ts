// Curated menu taxonomy DATA (the big literal). Logic lives in groups.ts.
import {
  IconDots,
  IconKey,
  IconSettings,
  IconShieldLock,
  IconUser,
  IconUserCog,
} from "@tabler/icons-react";
import type { ComponentType } from "react";
import { t } from "@/lib/i18n/core";

type IconType = ComponentType<{ size?: number | string }>;

/**
 * Curated menu taxonomy. Resources auto-register from the generated schema; this
 * file buckets them into sidebar groups so a large flat list stays navigable. A
 * resource matches a group when its name is in `names`, starts with one of
 * `prefixes`, or matches `test`. Rules should be non-overlapping; `groupOf`
 * returns the first match (or OTHER as a safety net for anything unassigned).
 *
 * This is intentionally a MINIMAL EXAMPLE for the skeleton — just enough to show
 * the shape. Add your project's groups here; unmatched resources fall into
 * "Other" automatically, so you can grow the taxonomy incrementally.
 */
/**
 * A `names` entry: a bare resource name, or `{ key, label }` to also rename the
 * resource (e.g. `{ key: "user-profile", label: "Profiles" }`). The name is the
 * plural; `singular` gives the one-record form when it is not the plural less
 * its "s". Every screen uses the new name, not only the sidebar.
 */
export type NameRule =
  | string
  | {
      key: string;
      label: string;
      singular?: string;
      /** Listed only while this answers true (see `MenuItem.when`): a resource only some installations use. */
      when?: () => boolean;
    };

/** A rule that matches resource names by exact name, name prefix, or regex. */
export interface Matcher {
  prefixes?: string[];
  names?: NameRule[];
  test?: RegExp;
}

/** A curated second-level bucket inside a group (e.g. Access → "Roles"). */
export interface SubGroup extends Matcher {
  label: string;
  icon?: IconType;
  /**
   * Screens of the product's own listed under this heading, after its resources; a screen whose key is in
   * `names` takes that place instead. A subgroup of screens alone is listed too.
   */
  screens?: ScreenRule[];
}

/**
 * A screen the product wrote itself (a settings form, a report): it has no resource, so no rule can match it.
 * It is listed in the group's first section, after the group's resources, and opens `to`. A group is only
 * listed when it has a resource, so a group of screens alone needs one resource to carry them.
 */
export interface ScreenRule {
  /** A unique id for the screen; it never names a resource. */
  key: string;
  label: string;
  /** The path it opens. */
  to: string;
  /** The permission needed to see it; none means everyone. */
  permission?: string;
  /** The module it belongs to; hidden when the store does not run it (see `MenuItem.module`). */
  module?: string;
  icon?: IconType;
  /** Listed only while this answers true (see `MenuItem.when`). */
  when?: () => boolean;
}

export interface MenuGroup extends Matcher {
  key: string;
  label: string;
  icon: IconType;
  /** Curated second level. Absent → the group renders flat. */
  subgroups?: SubGroup[];
  /** Screens of the product's own, listed with the group's resources. */
  screens?: ScreenRule[];
  /** Its rail button sits at the rail's foot instead of with the apps (see `MenuApp.rail`). */
  rail?: "foot";
  /** The function it is grouped under on the rail (see `MenuApp.railGroup`). */
  railGroup?: string;
  /** What opening the app shows (see `MenuApp.landing`). */
  landing?: "overview" | "first-item";
}

export const MENU_GROUPS: MenuGroup[] = [
  {
    key: "access",
    label: "Users & Roles",
    icon: IconShieldLock,
    prefixes: ["user", "role", "permission"],
    names: ["profile"],
    subgroups: [
      {
        label: "Users",
        icon: IconUser,
        prefixes: ["user"],
        names: [{ key: "profile", label: "Profiles" }],
      },
      { label: "Roles", icon: IconUserCog, prefixes: ["role"] },
      { label: "Permissions", icon: IconKey, prefixes: ["permission"] },
    ],
  },
  {
    key: "system",
    label: "System",
    icon: IconSettings,
    prefixes: ["system-", "setting"],
    names: ["sysparam"],
  },
];

/** Where a resource no group claims lands; named in the current language when read. */
export const OTHER_GROUP: MenuGroup = {
  key: "other",
  get label() {
    return t("shell.menu.other");
  },
  icon: IconDots,
};
