import type { ComponentType, ReactNode } from "react";
import type { ListTabCondition } from "@/crud/types";

/**
 * An app's overview ("Ringkasan"): the first screen after a rail click, in three slots read top to bottom.
 *
 * 1. `needsYou`: what waits for the person, one tile each, with a count and a link to the list of exactly those
 *    rows. A tile with nothing waiting stays, quiet.
 * 2. `reports`: a few small figures or charts about how the app's work is going.
 * 3. `actions`: the moves people start here most often.
 *
 * `reportPages` adds links to the app's full report pages in the head of the second slot.
 *
 * A product gives the engine its overviews once at startup with `setAppOverviews`, keyed by app id. An app with
 * none opens its first screen instead (see `landingItem`), so an overview is only written where it says
 * something the sidebar does not.
 *
 * Words are read when the overview is drawn: write a label as a getter (`get label() { return t("…") }`) so it
 * follows the language the person picks.
 */

type OverviewIcon = ComponentType<{ size?: number | string; stroke?: number }>;

/** A span of days the overview's figures may be read over ("7 days", "30 days"). */
export interface OverviewPeriod {
  id: string;
  label: string;
  /** How many whole days, ending today. */
  days: number;
}

/** What a tile's count hook answers. */
export interface OverviewCount {
  /** The number; undefined while it loads or when it failed. */
  count: number | undefined;
  loading?: boolean;
  /** Set when the count could not be read: the tile says so and offers to try again. */
  error?: unknown;
  retry?: () => void;
}

/** What a report's data hook answers. */
export interface OverviewData<T> {
  data: T | undefined;
  loading?: boolean;
  error?: unknown;
  retry?: () => void;
}

/**
 * One "needs you" tile. Its count comes from one of three places, in this order:
 *
 * - `tab`: a status tab of a resource's list, counted the way the list counts it; the tile opens the list on
 *   that tab. The tile, the tab and anything else that reads the tab agree by construction.
 * - `where`: conditions on a resource's list; the tile opens the list narrowed to them (`?where=`).
 * - `useCount` + `to`: a count of the product's own and where it leads.
 */
export interface NeedsYouTile {
  key: string;
  label: string;
  icon?: OverviewIcon;
  tab?: { resource: string; id: string };
  where?: { resource: string; conditions: readonly ListTabCondition[] };
  useCount?: (period: OverviewPeriod | undefined) => OverviewCount;
  /** Where the tile leads; required with `useCount`, and overrides the list link of `tab` or `where`. */
  to?: string;
  /**
   * The words of the tile's way in, under its note in the card look ("Process orders" with an arrow). Absent: the
   * whole tile is the link and nothing says so.
   */
  cta?: string;
  /** A second, quiet line under the label ("oldest 2 h", "Rp 1.2 m"), read while the tile is on screen. */
  useNote?: (count: number | undefined) => string | undefined;
  /** Shown only while it counts something: for a rare fault that should not take a place when there is none. */
  hideWhenZero?: boolean;
  /** `danger` for a count that is a fault rather than work waiting (red instead of amber). */
  tone?: "attention" | "danger";
  /** The permission needed to see the tile; a `tab` or `where` tile also needs its resource's read. */
  permission?: string;
}

/** One small report. The frame draws its loading, empty and error states; `render` draws only the data. */
// biome-ignore lint/suspicious/noExplicitAny: a report list mixes reports of different data shapes
export interface OverviewReport<T = any> {
  key: string;
  title: string;
  icon?: OverviewIcon;
  /** Read with the period the person picked (undefined on an overview without periods). */
  useData: (period: OverviewPeriod | undefined) => OverviewData<T>;
  render: (data: T, period: OverviewPeriod | undefined) => ReactNode;
  /** True when there is nothing to draw; `empty` is then said instead. */
  isEmpty?: (data: T) => boolean;
  empty?: string;
  /** "See all": the screen the report summarises. */
  to?: string;
  /** True when it follows the period switch: its card then names the period. */
  byPeriod?: boolean;
  /** Columns it spans on a wide screen (1–3); a phone always stacks. */
  span?: 1 | 2 | 3;
  permission?: string;
}

/** One quick action. The first one the person may see is the filled pill; the rest are quiet. */
export interface OverviewAction {
  key: string;
  label: string;
  icon?: OverviewIcon;
  to?: string;
  onClick?: () => void;
  permission?: string;
}

/**
 * A page of the app that goes further than a small report card: a full report with its own period, figures and
 * tables. It is drawn as a link in the head of the Reports section, so the overview is the way in.
 */
export interface OverviewReportPage {
  key: string;
  label: string;
  icon?: OverviewIcon;
  /** The page's address. */
  to: string;
  /** The permission needed to see the link; the page's own route should ask the same. */
  permission?: string;
}

export interface AppOverview {
  /** One line under the app's name. */
  sub?: string;
  needsYou?: readonly NeedsYouTile[];
  reports?: readonly OverviewReport[];
  actions?: readonly OverviewAction[];
  /**
   * The app's full report pages, linked from the head of the Reports section (shown even when `reports` is empty).
   * A link the person may not see is left out; with none left, nothing is drawn.
   */
  reportPages?: readonly OverviewReportPage[];
  /** The spans of days the reports can be read over, shown as a switch; the first is the default. */
  periods?: readonly OverviewPeriod[];
  /** The period the overview opens on, by id; absent, the first. */
  defaultPeriod?: string;
}

let overviews: Record<string, AppOverview> = {};

/** Give the engine each app's overview, keyed by app id. Replaces any earlier set. */
export function setAppOverviews(map: Record<string, AppOverview>): void {
  overviews = map;
}

/** The overview of an app, if the product gave one. */
export const appOverview = (appId: string): AppOverview | undefined => overviews[appId];

/** Forget every overview (test seam; `resetMenu` calls it too). */
export function resetAppOverviews(): void {
  overviews = {};
}
