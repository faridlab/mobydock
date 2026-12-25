import { session } from "@/lib/api/adapters";
import { api } from "@/lib/api/client";

/**
 * Moving a signed-in person to another workspace's admin without a second sign-in.
 *
 * The code travels in the address's fragment (`#handover=…`): a fragment never reaches a server and never shows
 * in a `Referer`. The admin it lands on trades the code for its own token on start, then takes it out of the
 * address. Where the backend cannot hand over a sign-in, or the code is refused, the person simply signs in there.
 */
export const HANDOVER_PARAM = "handover";

/** The address with a hand-over code in its fragment, replacing any fragment it had. */
export function handoverUrl(url: string, code: string): string {
  const target = new URL(url);
  target.hash = `${HANDOVER_PARAM}=${encodeURIComponent(code)}`;
  return target.toString();
}

/**
 * The hand-over code this page was opened with, if any, taken out of the address (the rest of the fragment
 * stays), so a reload or a copied link never carries it again.
 */
export function takeHandoverCode(
  loc: Pick<Location, "hash" | "pathname" | "search"> = window.location,
  history: Pick<History, "replaceState" | "state"> = window.history,
): string | null {
  const params = new URLSearchParams(loc.hash.replace(/^#/, ""));
  const code = params.get(HANDOVER_PARAM);
  if (code === null) return null;
  params.delete(HANDOVER_PARAM);
  const rest = params.toString();
  history.replaceState(history.state, "", `${loc.pathname}${loc.search}${rest ? `#${rest}` : ""}`);
  return code || null;
}

/**
 * Open another workspace's admin signed in as the same person: a code is asked for at the moment of the click
 * (it is valid only briefly) and carried in the address. Without a hand-over on this backend, or when the code
 * cannot be had, the admin opens as a plain link and asks for a sign-in.
 */
export async function openSignedIn(
  url: string,
  target: string,
  go: (url: string) => void = (u) => window.location.assign(u),
): Promise<void> {
  if (!session.handover) return go(url);
  try {
    const code = await session.handover.create(api, target);
    go(handoverUrl(url, code));
  } catch {
    go(url);
  }
}

// The code this page was opened with, taken out of the address once, and its one redemption. Kept for the page's
// life: a router created on first render reads the address before any effect runs, so the code must already be
// gone by then, and React may run the start-up effect twice in development.
let startupCode: string | null | undefined;
let startupToken: Promise<string | null> | undefined;

/** Take the hand-over code out of the address now, before anything else reads it; the same answer on every call. */
export function takeStartupHandover(): string | null {
  if (startupCode === undefined) startupCode = takeHandoverCode();
  return startupCode;
}

/** The token the start-up code is worth here, asked for once; null without a code, a capability or a yes. */
export function redeemStartupHandover(): Promise<string | null> {
  if (startupToken === undefined) {
    const code = takeStartupHandover();
    const handover = session.handover;
    startupToken =
      code && handover ? handover.redeem(api, code).catch(() => null) : Promise.resolve(null);
  }
  return startupToken;
}

/** For tests: forget the start-up code and its redemption, as a new page would. */
export function resetStartupHandover(): void {
  startupCode = undefined;
  startupToken = undefined;
}
