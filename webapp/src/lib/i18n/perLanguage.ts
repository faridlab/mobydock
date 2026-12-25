import { getLocale, type Locale } from "./core";

/**
 * A value built from words (a form schema whose fields are described in the person's language), built when it is
 * first read and again after the language changes, never when the module loads: no language is in yet then.
 * `get schema() { return reasonSchema(); }` on an action keeps the same object until the language switches.
 */
export function perLanguage<T>(build: () => T): () => T {
  let built: { locale: Locale; value: T } | null = null;
  return () => {
    const locale = getLocale();
    if (!built || built.locale !== locale) built = { locale, value: build() };
    return built.value;
  };
}
