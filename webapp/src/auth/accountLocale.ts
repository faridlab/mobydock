import { session } from "@/lib/api/adapters";
import { api } from "@/lib/api/client";
import { chooseLocale, LOCALES, type Locale } from "@/lib/i18n/core";

/**
 * The person's language on their account, for a backend that keeps one (`SessionProfile.locale`).
 *
 * The browser keeps the choice too (`chooseLocale`), so the interface starts in it before the session is
 * known; the account is what follows the person to another device.
 */

/** The shipped language a saved account value names, or null when none is saved or the app does not ship it. */
export function accountLocale(value: string | null | undefined): Locale | null {
  return (LOCALES as readonly string[]).includes(value ?? "") ? (value as Locale) : null;
}

/**
 * Adopt the language saved on the account: it wins over this browser's own copy, which is rewritten to match.
 * Nothing saved (null) leaves the browser's choice, or the product's starting language, as it is.
 */
export function applyAccountLocale(value: string | null | undefined): void {
  const locale = accountLocale(value);
  if (locale) chooseLocale(locale);
}

/**
 * Save the language the person just picked on their account. Fire and forget: a refusal or an unreachable
 * service is ignored, so the choice still holds in this browser.
 */
export async function saveAccountLocale(locale: Locale): Promise<void> {
  if (!session.saveLocale) return;
  try {
    await session.saveLocale(api, locale);
  } catch {
    // Kept in the browser only; the next pick saves again.
  }
}
