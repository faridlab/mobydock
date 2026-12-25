import type { Locale } from "./core";

/**
 * The names a product gives its resources and screens, per language. Kept apart from the lookup in
 * `crud/labels.ts`, which reads the menu and the resource registry, so resetting it pulls in neither.
 */

/** A product's name for a resource or screen in one language. */
export interface LabelOverride {
  singular: string;
  plural: string;
  menu?: string;
  search?: string;
}

const perLocale: Partial<Record<Locale, Record<string, LabelOverride>>> = {};

/**
 * Name resources and screens in one language, keyed by their menu key. Merges with names given earlier, so a
 * product can call it once per language at startup.
 */
export function setResourceLabels(locale: Locale, labels: Record<string, LabelOverride>): void {
  perLocale[locale] = { ...perLocale[locale], ...labels };
}

/** The name given for a key in a language, if any. */
export const givenLabel = (locale: Locale, key: string): LabelOverride | undefined =>
  perLocale[locale]?.[key];

/** Forget every name given with `setResourceLabels` (test seam). */
export function resetResourceLabels(): void {
  for (const k of Object.keys(perLocale)) delete perLocale[k as Locale];
}
