/** What a key pressed in a message box does. */
export type ComposerKeyAction = "send" | "newline" | null;

/** The parts of a key event the rule reads. */
export interface ComposerKeyEvent {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  /** True while an input method is still choosing a word: its Enter confirms the word, not the message. */
  isComposing?: boolean;
}

/**
 * The message box's keys: Enter sends; Shift+Enter (or Alt+Enter) starts a new line; an Enter that confirms an
 * input method's word does neither. A phone keyboard's send key is an Enter, so it sends too.
 */
export function composerKey(event: ComposerKeyEvent): ComposerKeyAction {
  if (event.key !== "Enter" || event.isComposing) return null;
  if (event.shiftKey || event.altKey) return "newline";
  return "send";
}

/** The longest query a "/" picker reads; anything longer is a sentence that happens to start with "/". */
export const SLASH_QUERY_MAX = 40;

/**
 * The words typed after a "/" that opens the current line, up to the caret ("/ongk" gives "ongk", a bare "/"
 * gives ""), or null when the line does not start with one. Only the line the caret is on counts, and a query
 * longer than `SLASH_QUERY_MAX` is not one.
 */
export function slashQuery(text: string, caret: number = text.length): string | null {
  const before = text.slice(0, caret);
  const lineStart = before.lastIndexOf("\n") + 1;
  const line = before.slice(lineStart);
  if (!line.startsWith("/")) return null;
  const query = line.slice(1);
  return query.length > SLASH_QUERY_MAX ? null : query;
}

/**
 * The text with the current line's "/query" (up to the caret) replaced by `insert`, and where the caret goes:
 * just after what was put in.
 */
export function replaceSlash(
  text: string,
  caret: number,
  insert: string,
): { text: string; caret: number } {
  const before = text.slice(0, caret);
  const lineStart = before.lastIndexOf("\n") + 1;
  const next = text.slice(0, lineStart) + insert + text.slice(caret);
  return { text: next, caret: lineStart + insert.length };
}

/** The next item a keyboard picks in a list of `length`, from `active`, going `step` (wrapping round). */
export function stepActive(active: number, length: number, step: 1 | -1): number {
  if (length <= 0) return -1;
  if (active < 0) return step === 1 ? 0 : length - 1;
  return (active + step + length) % length;
}
