/**
 * The service's own sentences, said in the app's words.
 *
 * A rule the service checks by hand (a choice type with no choices, a unit on
 * a text field) is refused with one fixed English sentence and no code beside
 * it, so the error table (`@/lib/errorText`) has nothing to key on and the
 * sentence would reach an Indonesian screen as it came. A product that knows
 * such a sentence registers it here with the words it wants in its place; a
 * refusal carrying exactly that sentence, under a field or as the message, is
 * then shown in them. A sentence nobody registered passes through untouched.
 *
 * The words are a function, read when the refusal arrives, so they follow the
 * language the screen is in at that moment.
 *
 * A service that gives such a rule a stable code (a `violations` list beside the
 * sentences) does not need the sentence: a product registers the code instead
 * (`setServerRuleTexts`), and the words no longer depend on how the service
 * phrases the sentence. Registering both is right while the service might be an
 * older one: the code is used when the refusal carries it, the sentence when not.
 */

export interface ServerSentence {
  /** The sentence exactly as the service sends it. */
  sentence: string;
  /** What to show in its place. */
  text: () => string;
}

const known = new Map<string, () => string>();

/** Register sentences (adds to, and replaces entries of, what is already registered). */
export function setServerSentences(entries: readonly ServerSentence[]): void {
  for (const { sentence, text } of entries) known.set(sentence.trim(), text);
}

/** Laravel appends "(and 2 more errors)" to the first sentence of a refusal that lists several. */
const MORE_ERRORS = /\s*\(and \d+ more errors?\)\s*$/;

/** The words registered for `sentence`, or `sentence` itself when there are none. */
export function serverSentenceText(sentence: string): string {
  if (known.size === 0) return sentence;
  const withoutMore = sentence.replace(MORE_ERRORS, "");
  const text = known.get(withoutMore.trim());
  if (!text) return sentence;
  // What follows the sentence proper ("(and 2 more errors)") is kept as it came; the sentence's own surrounding
  // whitespace is not, so the cut is taken from the end of what was matched, never from the trimmed length.
  return `${text()}${sentence.slice(withoutMore.length)}`;
}

/** A rule the service names by a stable code, in the words a product gives it. */
export interface ServerRule {
  /** The code exactly as the service sends it (`violations[].code`). */
  code: string;
  /** What to show for it, given the values the rule was checked against (`violations[].params`). */
  text: (params: Readonly<Record<string, unknown>>) => string;
}

const knownRules = new Map<string, ServerRule["text"]>();

/** Register rule codes (adds to, and replaces entries of, what is already registered). */
export function setServerRuleTexts(entries: readonly ServerRule[]): void {
  for (const { code, text } of entries) knownRules.set(code, text);
}

/** Whether a product registered words for `code`. */
export function hasServerRuleText(code: string): boolean {
  return knownRules.has(code);
}

/** The words registered for `code`, or undefined when there are none. */
export function serverRuleText(
  code: string | undefined,
  params: Readonly<Record<string, unknown>> = {},
): string | undefined {
  return code ? knownRules.get(code)?.(params) : undefined;
}

const knownRefusals = new Map<string, () => string>();

/**
 * Register the words for refusals the service names by a stable code (`error.code` of the refusal's own body, not a
 * field rule's). A refusal carrying a registered code is shown in these words wherever its message is read
 * (`getErrorMessage`, a dialog's alert, a toast), so a screen need not know the code. Adds to, and replaces, what is
 * already registered.
 */
export function setRefusalTexts(entries: readonly { code: string; text: () => string }[]): void {
  for (const { code, text } of entries) knownRefusals.set(code, text);
}

/** The words registered for a refusal `code`, or undefined when there are none. */
export function refusalText(code: string | undefined): string | undefined {
  return code ? knownRefusals.get(code)?.() : undefined;
}
