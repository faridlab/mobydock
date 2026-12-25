import { useCallback, useSyncExternalStore } from "react";
import {
  getLocale,
  type Locale,
  type MessageKey,
  subscribe,
  type Translate,
  translate,
} from "./core";
import type { Vars } from "./types";

/** The current language, re-rendering the component when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

/** `t` bound to the current language, re-rendering the component when it changes. */
export function useT(): Translate {
  const locale = useLocale();
  return useCallback((key: MessageKey, vars?: Vars) => translate(locale, key, vars), [locale]);
}
