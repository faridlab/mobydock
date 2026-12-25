import { t } from "@/lib/i18n/core";
import { getErrorMessage, isConnectionFailure } from "./client";

/**
 * A failed load, said to the person using the screen.
 *
 * The raw message (a database error, a request URL, a status line) is what an
 * engineer needs and exactly what a person reading the screen cannot use: it
 * reads as the app being broken in a way they caused. So the screen says what
 * did not load and what to do, and the raw text is kept as `detail` for a
 * "show details" disclosure that support can read out.
 */
export interface FriendlyError {
  /** Why it failed, in the words a screen picks its art by: no connection, not allowed, not there, or else. */
  kind: "offline" | "denied" | "gone" | "failed";
  title: string;
  body: string;
  /** The original message, for a disclosure — never the headline. */
  detail: string;
  /** Whether asking again can help: not when the thing is not there (404), which no retry brings back. */
  retryable: boolean;
}

/** The HTTP status an error carries, however the client wrapped it; null when none. */
export const statusOf = (error: unknown): number | null => {
  if (!error || typeof error !== "object") return null;
  const e = error as { status?: unknown; response?: { status?: unknown } };
  if (typeof e.status === "number") return e.status;
  if (typeof e.response?.status === "number") return e.response.status;
  const m = /status code (\d{3})/i.exec(getErrorMessage(error, ""));
  return m ? Number(m[1]) : null;
};

export function friendlyError(error: unknown, what: string): FriendlyError {
  const detail = getErrorMessage(error, "");
  const status = statusOf(error);
  const offline =
    status === 0 ||
    isConnectionFailure(error) ||
    /network error|failed to fetch|unable to connect/i.test(detail);
  if (offline) {
    return {
      kind: "offline",
      title: t("errors.load.unreachable"),
      body: t("errors.load.unreachableBody"),
      detail,
      retryable: true,
    };
  }
  if (status === 401 || status === 403) {
    return {
      kind: "denied",
      title: t("errors.load.denied", { what }),
      body: t("errors.load.deniedBody"),
      detail,
      retryable: true,
    };
  }
  // A record that was deleted, or never existed, is said so; "try again" would send someone to wait for it.
  if (status === 404) {
    return {
      kind: "gone",
      title: t("errors.load.gone"),
      body: t("errors.load.goneBody"),
      detail,
      retryable: false,
    };
  }
  return {
    kind: "failed",
    title: t("errors.load.failed", { what }),
    body: t("errors.load.failedBody"),
    detail,
    retryable: true,
  };
}
