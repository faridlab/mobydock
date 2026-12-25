import dayjs from "dayjs";
import idDayjs from "dayjs/locale/id";
import { LOCALE } from "@/lib/config";
import type { en } from "./messages/en";
import type { Message, Messages, PluralMessage, Vars } from "./types";

/**
 * The interface's words, in the language the person reads.
 *
 * Pure and React-free; the hooks are in `react.ts`.
 *
 * Every word the engine shows is looked up by a stable key in a typed dictionary, one per language. English is
 * the reference: its keys are the full set, and every other language must have exactly the same keys, so a key
 * left out of a translation fails the type check rather than showing a raw key on screen.
 *
 * The language starts from the formatting locale (`VITE_LOCALE`, "id-ID" → Indonesian) and can be changed while
 * the app runs with `setLocale`. A product adds words of its own, or rewords the engine's, with
 * `extendMessages`.
 *
 * Each language's dictionary is a file of its own, fetched the first time the language is used: a person who reads
 * one language never downloads the other. The language in use is loaded before the first render (`localeReady`),
 * so no screen ever shows a raw key; a switch to a language not loaded yet (`setLocale`, `chooseLocale`) waits for
 * its file, then switches. A product's own words come the same way: `extendMessagesLazy` names a loader per
 * language, run together with the engine's.
 */

/** The languages the engine ships. */
export const LOCALES = ["en", "id"] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language named in itself, as a language menu lists them: a person finds theirs without reading the rest. */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", id: "Bahasa Indonesia" };

/** Every key the engine's dictionaries define. */
export type EngineMessageKey = keyof typeof en;

/**
 * Keys a product adds with `extendMessages`. A product that wants its own keys type checked declares them by
 * augmenting this interface:
 *
 *   declare module "@/lib/i18n/core" { interface CustomMessages { "shop.welcome": true } }
 */
// biome-ignore lint/suspicious/noEmptyInterface: an extension point products augment with their own keys
export interface CustomMessages {}

export type MessageKey = EngineMessageKey | (keyof CustomMessages & string);

type Dictionary = Record<EngineMessageKey, Message>;

// Each language's dictionary must carry every English key, and no other: the declared type below is what
// makes a missing or misspelled key in `id` a type error. Each is its own chunk of the build.
const LOADERS: Record<Locale, () => Promise<Dictionary>> = {
  en: async () => (await import("./messages/en")).en,
  id: async () => (await import("./messages/id")).id,
};

/** The dictionaries fetched so far. */
const DICTIONARIES: Partial<Record<Locale, Dictionary>> = {};

/** The engine language for a BCP-47 tag: its language subtag when the engine ships it, else English. */
export function resolveLocale(tag: string | undefined | null): Locale {
  const lang = (tag ?? "").toLowerCase().split(/[-_]/)[0];
  return (LOCALES as readonly string[]).includes(lang) ? (lang as Locale) : "en";
}

const extensions: Record<Locale, Messages> = { en: {}, id: {} };

/** A product's words that arrive with a language's file: one loader per source, its answer kept once it is in. */
interface LazySource {
  load: () => Promise<Messages>;
  words?: Messages;
  loading?: Promise<void>;
}
const lazySources: Record<Locale, LazySource[]> = { en: [], id: [] };

const CHOSEN_KEY = "bb.locale";

/** The language this person chose in this browser (`chooseLocale`), or null when they have not. */
export function chosenLocale(): Locale | null {
  try {
    const saved = localStorage.getItem(CHOSEN_KEY);
    return (LOCALES as readonly string[]).includes(saved ?? "") ? (saved as Locale) : null;
  } catch {
    return null;
  }
}

// A language the person chose beats the product's starting language, so it holds from the first render.
const chosenAtStart = chosenLocale();
let current: Locale = chosenAtStart ?? resolveLocale(LOCALE);
if (chosenAtStart && typeof document !== "undefined") document.documentElement.lang = chosenAtStart;
const listeners = new Set<() => void>();

/**
 * dayjs's Indonesian, with two corrections: August is "Agu", as every browser's `Intl` writes it (dayjs has "Agt"), and
 * a past time is "3 jam lalu", with a number for one of anything ("1 jam lalu"), never "sejam yang lalu".
 */
dayjs.locale(
  {
    ...idDayjs,
    monthsShort: [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "Mei",
      "Jun",
      "Jul",
      "Agu",
      "Sep",
      "Okt",
      "Nov",
      "Des",
    ],
    relativeTime: {
      ...idDayjs.relativeTime,
      past: "%s lalu",
      m: "1 menit",
      h: "1 jam",
      d: "1 hari",
      M: "1 bulan",
      y: "1 tahun",
    },
  },
  undefined,
  true,
);

// Month and day names and relative times ("2 hari lalu") follow the language: dayjs reads one global locale, which
// tracks the interface's.
dayjs.locale(current);

function notify(): void {
  for (const l of listeners) l();
}

/** The language the interface speaks now. */
export const getLocale = (): Locale => current;

/** Fetch the words of a language: the engine's dictionary and every product source for it. Fetched once. */
export function loadLocale(locale: Locale): Promise<void> {
  const engine = DICTIONARIES[locale]
    ? Promise.resolve()
    : LOADERS[locale]().then((dict) => {
        DICTIONARIES[locale] = dict;
      });
  const product = lazySources[locale].map((source) => {
    source.loading ??= source.load().then((words) => {
      source.words = words;
    });
    return source.loading;
  });
  return Promise.all([engine, ...product]).then(notifyWhenSettled(locale));
}

/** Whether every word of the language is in: nothing is left to fetch. */
function isLoaded(locale: Locale): boolean {
  return !!DICTIONARIES[locale] && lazySources[locale].every((source) => source.words);
}

/** A language fetched after it was already in use (a late source) re-draws what reads it. */
const notifyWhenSettled = (locale: Locale) => (): void => {
  if (locale === current) notify();
};

/**
 * Resolves once the language in use has its words. `main.tsx` waits for it before the first render, so the first
 * paint is in the person's language and never shows a key.
 */
export const localeReady = (): Promise<void> => loadLocale(current);

let requested = 0;
function apply(locale: Locale): void {
  current = locale;
  dayjs.locale(locale);
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  notify();
}

/**
 * Switch the interface's language, once its words are in, and say when that is. A language already loaded switches
 * at once (the promise is already resolved); one not fetched yet switches when its file arrives. Asking for another
 * language meanwhile cancels the earlier switch. Asking for the language already in use switches nothing, but still
 * fetches any of its words not in yet (a source registered after the first load), and resolves when they are.
 */
export function switchLocale(locale: Locale): Promise<void> {
  requested += 1;
  if (isLoaded(locale)) {
    if (locale !== current) apply(locale);
    return Promise.resolve();
  }
  const mine = requested;
  return loadLocale(locale).then(() => {
    if (mine === requested && locale !== current) apply(locale);
  });
}

/**
 * Switch the interface's language. Components that read words through `useT` re-render. A language whose words are
 * in switches before this returns; one not fetched yet switches when its file arrives (`switchLocale` is the
 * same with a promise to wait on).
 */
export function setLocale(locale: Locale): void {
  void switchLocale(locale);
}

/**
 * A person's own choice of language: switch now and keep it in this browser, so it holds on the next visit and
 * wins over the product's starting language (`VITE_LOCALE`). Use `setLocale` for a language the product sets.
 */
export function chooseLocale(locale: Locale): void {
  try {
    localStorage.setItem(CHOSEN_KEY, locale);
  } catch {
    // Not kept: the choice still holds for this visit.
  }
  setLocale(locale);
}

/**
 * Add a product's own words to a language, or reword the engine's: a key the engine already has is replaced
 * for that language. Called at startup, before the first render. A key a product adds in English but not in
 * another language falls back to its English words there.
 */
export function extendMessages(locale: Locale, messages: Messages): void {
  extensions[locale] = { ...extensions[locale], ...messages };
  notify();
}

/**
 * Add a product's own words to a language from a file fetched with it (`import("./words/id")`), so the words of a
 * language nobody reads are never downloaded. The words count as `extendMessages` ones, once `loadLocale` (or
 * `localeReady`) has fetched them; words given with `extendMessages` itself win over them. Register before the
 * first render.
 */
export function extendMessagesLazy(locale: Locale, load: () => Promise<Messages>): void {
  lazySources[locale].push({ load });
}

/** Back to the starting language with no product words (test seam). */
export function resetI18n(): void {
  try {
    localStorage.removeItem(CHOSEN_KEY);
  } catch {
    // Nothing kept to forget.
  }
  current = resolveLocale(LOCALE);
  dayjs.locale(current);
  extensions.en = {};
  extensions.id = {};
  lazySources.en = [];
  lazySources.id = [];
  notify();
}

const pluralRules = new Map<Locale, Intl.PluralRules>();
function pluralOf(locale: Locale, count: number): string {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules.select(count);
}

const numbers = new Intl.NumberFormat(LOCALE);

function pick(locale: Locale, msg: PluralMessage, count: unknown): string {
  if (typeof count !== "number") return msg.other;
  const form = pluralOf(locale, count) as keyof PluralMessage;
  return msg[form] ?? msg.other;
}

/** A word of one language: a product's own, from a lazy file, then the engine's. */
function ownWord(locale: Locale, key: string): Message | undefined {
  const lazy = lazySources[locale];
  let found: Message | undefined = extensions[locale][key];
  for (let i = lazy.length - 1; found === undefined && i >= 0; i--) found = lazy[i].words?.[key];
  return found ?? (DICTIONARIES[locale] as Messages | undefined)?.[key];
}

function lookup(locale: Locale, key: string): Message | undefined {
  return ownWord(locale, key) ?? (locale === "en" ? undefined : ownWord("en", key));
}

const warned = new Set<string>();
/** A word read before its language's file arrived shows as a raw key: say so while developing, once per word. */
function warnEarlyRead(locale: Locale, key: string): void {
  if (!import.meta.env.DEV || DICTIONARIES[locale] || warned.has(key)) return;
  warned.add(key);
  console.warn(
    `i18n: "${key}" was read before the ${locale} words were loaded (await localeReady())`,
  );
}

/**
 * The words for `key` in `locale`, with `{name}` placeholders filled from `vars`. `{Name}` takes `name` with its
 * first letter capitalised, for a sentence that starts with it.
 */
export function translate(locale: Locale, key: MessageKey, vars?: Vars): string {
  const msg = lookup(locale, key);
  if (msg === undefined) {
    warnEarlyRead(locale, key);
    return key;
  }
  const text = typeof msg === "string" ? msg : pick(locale, msg, vars?.count);
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = vars[name];
    if (v !== undefined) return typeof v === "number" ? numbers.format(v) : v;
    // `{Plural}` is `plural` at the start of a sentence: the same words, first letter capitalised.
    const lower = vars[name[0].toLowerCase() + name.slice(1)];
    if (typeof lower === "string" && name[0] !== name[0].toLowerCase())
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    return whole;
  });
}

/**
 * The words for `key` in the current language. For code outside a component (a column definition, a toast);
 * a component reads through `useT` so it follows a language switch.
 */
export function t(key: MessageKey, vars?: Vars): string {
  return translate(current, key, vars);
}

/** Be told when the language or the words change; returns the way to stop. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type Translate = (key: MessageKey, vars?: Vars) => string;
