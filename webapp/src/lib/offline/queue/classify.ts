import type { FailureKind, SendFailure } from "./types";

/** Server answers that are about the moment, not the move: ask again later. */
const TRY_LATER = new Set([408, 425, 429]);

/**
 * How a failed send is read.
 *
 * - `wait`: no answer at all (status 0: no signal, a timeout). Nothing is held against the move; it goes again when
 *   the signal is back.
 * - `signin`: the session ended (401, after the client's own refresh failed). The move stays and goes after the next
 *   sign-in, as the same person.
 * - `retry`: the service is busy or broken (408, 425, 429, 5xx). The move goes again, and after a few of these it is
 *   given up as refused so one poison move cannot hold every move behind it.
 * - `refused`: the service read it and said no (any other 4xx). The service's word is kept for the person.
 */
export function classify(failure: SendFailure): FailureKind {
  const { status } = failure;
  if (status === 0) return "wait";
  if (status === 401) return "signin";
  if (TRY_LATER.has(status) || status >= 500) return "retry";
  return "refused";
}
