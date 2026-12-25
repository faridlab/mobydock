/**
 * Why the last session ended on its own, said again on the sign-in page.
 *
 * A service may end a session for a reason the person should hear (an idle limit, or a longest age a session may reach):
 * it answers the refresh with a stable code, the client notes it here, and the sign-in page shows the words a product
 * registered for that code until the next sign-in begins. Nothing is stored: a reload forgets it, and the next
 * refresh that is refused for the same reason notes it again.
 */
const words = new Map<string, () => string>();
let noted: string | null = null;

/** Register the words for the refresh refusals (`code`) that mean "the session ended; sign in again". */
export function setSessionEndReasons(
  entries: readonly { code: string; text: () => string }[],
): void {
  for (const { code, text } of entries) words.set(code, text);
}

/** Whether `code` is a refusal a product registered words for. */
export function endsSession(code: string | undefined): boolean {
  return code !== undefined && words.has(code);
}

/** Note that the session ended for the reason `code` names. */
export function noteSessionEnded(code: string): void {
  noted = code;
}

/** The sentence for the reason noted, or null when the last session did not end for a reason worth saying. */
export function sessionEndedText(): string | null {
  return noted ? (words.get(noted)?.() ?? null) : null;
}

/** Forget the reason: a new sign-in has begun. */
export function clearSessionEnded(): void {
  noted = null;
}
