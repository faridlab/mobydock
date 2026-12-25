import type { ComponentType } from "react";

/**
 * The resources the search palette looks records up in, besides listing every screen: a product names the few a
 * person searches by name or number (orders, products, customers). Each is one list search per pause in typing,
 * so the list stays short; without any, the palette finds screens only.
 */
let searched: readonly string[] = [];
let screensFirstBelow = 0;

/**
 * Name the resources the palette searches records of. `screensFirstBelow` is how many characters a query must
 * have before the records come ahead of the screens: a shorter query lists the screens first, where a person typing
 * "or" means the Orders screen, not an order. Absent (0), records are always first, as they were.
 */
export function setSearchedResources(
  names: readonly string[],
  options?: { screensFirstBelow?: number },
): void {
  searched = names;
  screensFirstBelow = Math.max(0, options?.screensFirstBelow ?? 0);
}

/** The query length under which screens are listed before records (0: never). */
export const screensFirstBelowLength = (): number => screensFirstBelow;

/**
 * The resources whose "New …" the palette offers as quick actions before anything is typed, the few a person
 * creates all day (an order, a product). Absent: the resources the palette searches records of.
 */
let quickCreates: readonly string[] | undefined;

export function setQuickCreates(names: readonly string[] | undefined): void {
  quickCreates = names;
}

export const quickCreateResources = (): readonly string[] => quickCreates ?? searched;

export const searchedResources = (): readonly string[] => searched;

/** How many records of each resource the palette shows, and how many characters start a lookup. */
export const RECORDS_PER_RESOURCE = 4;
export const MIN_QUERY = 2;

/** One answer of a search source: a record the palette opens at `to`. */
export interface SearchHit {
  id: string;
  label: string;
  description?: string;
  to: string;
}

/**
 * A place the palette looks records up that is not a registered resource: a service route the product reads by
 * hand (a directory of people, say). One lookup per pause in typing, shown as a group of its own.
 */
export interface SearchSource {
  /** Unique id of the source, part of its query key. */
  key: string;
  /** The group's heading, read each time the palette is drawn so it follows the language. */
  group: () => string;
  icon?: ComponentType<{ size?: number | string }>;
  /** Whether the caller may look here; a source the caller may not read is never asked. Absent: always. */
  allowed?: () => boolean;
  /** The matches of what was typed; at most `RECORDS_PER_RESOURCE` are shown. */
  find: (query: string) => Promise<SearchHit[]>;
}

let sources: readonly SearchSource[] = [];

/** Name the extra sources the palette searches records in, besides the registered resources. */
export function setSearchSources(next: readonly SearchSource[]): void {
  sources = next;
}

export const searchSources = (): readonly SearchSource[] => sources;
