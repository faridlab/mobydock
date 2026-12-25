/**
 * Which optional features the backend behind this build has, when the product already knows.
 *
 * A build that ships a screen or a menu entry for an optional backend feature (a team, a platform) can still run
 * against a backend installed without it, where that feature's API answers 404. Asking just to be refused puts a
 * red request on every load. A product that can tell from what it already has (a flag its host writes into the
 * page, say) gives the build a reader once at startup; the code that would ask first consults it and stays quiet
 * where the feature is known to be absent.
 *
 *   setBackendFeatures((feature) => (pageSaysSingleStore() ? false : undefined));
 *
 * The reader answers `false` only when the feature is known absent. `true` or `undefined` (not known) leave the
 * old behaviour: ask, and read a 404 as "not here". Without a reader every feature is unknown.
 *
 * Feature names used by the skeleton: `team` (the team API behind the people screens).
 */
export type BackendFeatureReader = (feature: string) => boolean | undefined;

let reader: BackendFeatureReader | null = null;

/** Give the build its reader (once, at startup). Pass null to remove it. */
export function setBackendFeatures(next: BackendFeatureReader | null): void {
  reader = next;
}

/** Whether the backend is known to lack the feature. True only on a definite "absent"; unknown is false. */
export function backendLacks(feature: string): boolean {
  return reader?.(feature) === false;
}

/** The skeleton's own name for the team API's feature. */
export const TEAM_FEATURE = "team";
