import { IconLanguage } from "@tabler/icons-react";
import {
  chooseLocale,
  getLocale,
  LOCALE_NAMES,
  LOCALES,
  type Locale,
  type Translate,
} from "@/lib/i18n/core";
import type { ShellMenuItem } from "./menus";

/**
 * The person's Language entry: a submenu of the languages the engine ships, each named in itself, the one in use
 * ticked. Choosing one switches the whole interface at once and is kept in this browser (`chooseLocale`).
 * `onChosen` is told the pick afterwards, for a session that keeps the language on the account too.
 */
export function languageEntry(t: Translate, onChosen?: (locale: Locale) => void): ShellMenuItem {
  const now = getLocale();
  return {
    key: "bb-language",
    label: t("shell.user.language"),
    icon: IconLanguage,
    children: LOCALES.map((locale) => ({
      key: `bb-language-${locale}`,
      label: LOCALE_NAMES[locale],
      checked: locale === now,
      action: () => {
        chooseLocale(locale);
        onChosen?.(locale);
      },
    })),
  };
}
