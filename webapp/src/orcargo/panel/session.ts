import { answerOf, type Method, problemOf, Refused, request, type Sender } from "../api";

export type Role = "viewer" | "operator" | "admin" | "owner";

/** From the one that may do least to the one that may do most. */
export const ROLES: readonly Role[] = ["viewer", "operator", "admin", "owner"];

export const atLeast = (role: Role, lowest: Role) => ROLES.indexOf(role) >= ROLES.indexOf(lowest);

/** Whom a person may manage: the same table as the server holds. */
export const manages = (mine: Role, theirs: Role) =>
  mine === "owner" || (mine === "admin" && !atLeast(theirs, "admin"));

// The only two things this browser keeps: the session, and the token that says it signed in before.
const SESSION = "orcargo.session";
const DEVICE = "orcargo.device";

/** For a browser that keeps nothing: they live as long as the page. */
const held = new Map<string, string>();

function stored(name: string): string {
  try {
    return localStorage.getItem(name) ?? "";
  } catch {
    return held.get(name) ?? "";
  }
}

function store(name: string, value: string | null): void {
  if (value === null) held.delete(name);
  else held.set(name, value);
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    // As above.
  }
}

export const sessionToken = () => stored(SESSION);
export const deviceToken = () => stored(DEVICE);

export interface SessionStart {
  token: string;
  device: string;
}

export function keepSession({ token, device }: SessionStart): void {
  store(SESSION, token);
  store(DEVICE, device);
}

export const dropSession = () => store(SESSION, null);

/** Whether another tab, or this one, changed the session when `event` came. */
export const isSessionEvent = (event: StorageEvent) => event.key === null || event.key === SESSION;

/** What the page does about an answer that is about the person, not about what was asked. */
export const on = {
  /** Nobody is known any more. */
  signedOut: () => {},
  /** Asks for the password; rejects when the person does not give it. */
  confirm: (): Promise<void> => Promise.reject(new Error("nobody to ask")),
  /** An authenticator app must be set up, or the role is not what the page thinks. */
  recheck: () => {},
};

/** A request of the person who signed in. */
async function ask<T>(path: string, method: Method, body: unknown, again: boolean): Promise<T> {
  const used = sessionToken();
  const answer = await request(path, method, used, body);
  try {
    return await answerOf<T>(answer);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if (error.status === 401) {
      // Another tab may have signed in meanwhile.
      if (sessionToken() && sessionToken() !== used) return ask(path, method, body, again);
      dropSession();
      on.signedOut();
    } else if (error.needs === "confirm" && !again) {
      await on.confirm();
      return ask(path, method, body, true);
    } else if (error.status === 403 && error.needs !== "confirm") {
      on.recheck();
    }
    throw error;
  }
}

export const personSender: Sender = <T>(path: string, method: Method, body?: unknown) =>
  ask<T>(path, method, body, false);

/** How long a sign-in or a link is tried again by itself while the panel is busy. */
const BUSY_FOR = 15_000;

/**
 * Tries again while the panel is busy, and says so meanwhile: it answers 503, or under load drops the request
 * of a stranger without an answer. With `crowded`, "too many at once" is tried again too; never for what holds
 * a password, as a wrong one has to be waited for by the person.
 */
export async function whileBusy<T>(
  work: () => Promise<T>,
  busy: (is: boolean) => void,
  crowded = false,
): Promise<T> {
  const until = Date.now() + BUSY_FOR;
  for (;;) {
    try {
      const value = await work();
      busy(false);
      return value;
    } catch (error) {
      const refused = error instanceof Refused ? error : null;
      const again =
        error instanceof TypeError ||
        refused?.status === 503 ||
        (crowded && refused?.status === 429 && refused.retryAfter !== null);
      // A dropped request costs the panel almost nothing and is over at once, so it is sent again soon.
      const wait = again ? (refused?.retryAfter ?? 1) * 1000 : 0;
      if (!again || Date.now() + wait > until) {
        busy(false);
        throw error;
      }
      busy(true);
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

/**
 * Why a password, a code or a link was not taken. A wrong one, one that must wait and a machine that is busy
 * are told apart, so that nobody doubts a password that was right.
 */
export function signInProblem(error: unknown): string {
  if (error instanceof Refused && error.status === 503) {
    return "The panel is busy. Nothing was wrong with what you typed: try again.";
  }
  if (error instanceof TypeError) {
    return "No answer from the panel: it may be busy, or not running. Is the SSH tunnel open? Nothing was wrong with what you typed: try again.";
  }
  const text = problemOf(error);
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.?!]$/.test(text) ? "" : ".");
}
