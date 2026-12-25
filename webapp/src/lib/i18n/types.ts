/**
 * The shapes the interface's words are written in.
 *
 * A message is a string with `{name}` placeholders, or, where the words change with a number, one string per
 * plural category of `Intl.PluralRules` ("one", "other"...). `other` is required because every language has
 * it; Indonesian needs nothing else, English adds `one`.
 */

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

export type PluralMessage = { other: string } & Partial<
  Record<Exclude<PluralCategory, "other">, string>
>;

export type Message = string | PluralMessage;

/** A set of messages keyed by stable keys ("list.tab.all"). */
export type Messages = Record<string, Message>;

/** What fills a message's placeholders. `count` also picks the plural form. */
export type Vars = Record<string, string | number>;
