/** How wide a found place is. It decides how close the map looks when the person picks it. */
export type PlaceLevel = "village" | "district" | "city" | "region";

/** One place a search found: a line to show and the coordinate to jump to. */
export interface PlaceResult {
  label: string;
  latitude: number;
  longitude: number;
  /** How wide the place is; the map zooms out for a wider one. Without it the map looks at street level. */
  level?: PlaceLevel;
}

/**
 * Finds places by a typed text. Called after the person pauses typing, with a signal that aborts when they type
 * on, so a slow answer never replaces a newer one. A rejection (any error) shows as "no places found".
 */
export type PlaceSearch = (query: string, signal: AbortSignal) => Promise<PlaceResult[]>;

/** The zoom the map flies to for each level of place. */
export const PLACE_ZOOM: Record<PlaceLevel, number> = {
  village: 16,
  district: 14,
  city: 12,
  region: 9,
};

/** Street level, for a place that gives no level. */
export const DEFAULT_PLACE_ZOOM = 16;

export const zoomForPlace = (place: Pick<PlaceResult, "level">): number =>
  place.level ? PLACE_ZOOM[place.level] : DEFAULT_PLACE_ZOOM;

let provider: PlaceSearch | undefined;

/**
 * Gives every map picker a search box that jumps the map to a place found by `fn` (a place name, an address
 * area). Without a provider the pickers show no box. Call once at start-up; pass `undefined` to remove it.
 */
export function setMapPlaceSearch(fn: PlaceSearch | undefined): void {
  provider = fn;
}

/** The registered search, if any. */
export function getMapPlaceSearch(): PlaceSearch | undefined {
  return provider;
}
