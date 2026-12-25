// Product data: which generated entities are their own screen, and which live inside another.
// Logic lives in buildResources.ts and childRelations.ts. Like menuGroups.data.ts this is a
// MINIMAL EXAMPLE for the skeleton — a product fills it in as its schema grows.

/**
 * Entities that are NOT a sidebar screen of their own, keyed by registry route key (kebab-case,
 * module-prefixed only on a collision). Roles:
 *
 *   TAB     a detail collection belonging to a parent record
 *   LINE    a document line, only meaningful inside its document
 *   SYSTEM  audit, cache, token or engine bookkeeping
 *
 * Anything ABSENT is treated as a MENU. That default is deliberate: a newly generated entity
 * shows up in the sidebar until someone classifies it, rather than silently disappearing.
 */
export const NON_MENU_RESOURCES: Record<string, "TAB" | "LINE" | "SYSTEM"> = {};

/**
 * Menus that are reference data or configuration. They stay reachable, but belong in a Settings
 * area rather than competing with the screens people work in daily.
 */
export const SETTINGS_RESOURCES: ReadonlySet<string> = new Set<string>();
