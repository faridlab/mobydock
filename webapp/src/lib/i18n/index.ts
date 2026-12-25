/**
 * The interface's words: typed dictionaries per language, `t` / `useT` to read them, `setLocale` to switch
 * language and `extendMessages` for a product's own words. Pure logic imports `@/lib/i18n/core`, which has no
 * React in it. See docs/reference/i18n.md.
 */
export {
  type CustomMessages,
  chooseLocale,
  chosenLocale,
  type EngineMessageKey,
  extendMessages,
  extendMessagesLazy,
  getLocale,
  LOCALE_NAMES,
  LOCALES,
  type Locale,
  loadLocale,
  localeReady,
  type MessageKey,
  resetI18n,
  resolveLocale,
  setLocale,
  subscribe,
  switchLocale,
  type Translate,
  t,
  translate,
} from "./core";
export { perLanguage } from "./perLanguage";
export { useLocale, useT } from "./react";
export type { Message, Messages, PluralMessage, Vars } from "./types";
