/**
 * Token storage strategy.
 *
 * Three pieces, split by what each one grants:
 *
 *  - The REFRESH token is an httpOnly cookie the service sets on sign-in
 *    (`Secure; SameSite=Strict; Path=/api/v1/auth`, no Max-Age). The page never
 *    sees it, so a script injected into the page cannot carry it off; the
 *    browser attaches it to the auth calls, which send `credentials: include`.
 *    It is a session cookie — closing the browser ends the session — unless
 *    the person ticked "Keep me signed in", which asks the service for one
 *    that outlives the browser (login sends `remember_me`).
 *  - The ACCESS token is IN-MEMORY only. It is short-lived and is minted again
 *    from the cookie on every reload (tryRefresh).
 *  - The cached profile (`backbone.user`) stays in localStorage, alongside the
 *    persisted query cache in IndexedDB. It grants nothing on its own; it only
 *    lets the OFFLINE bootstrap render the panel without a round-trip to
 *    /auth/me.
 *
 * That split is what keeps the offline PWA working. An app cold-started offline
 * cannot reach the refresh route, but it CAN restore a read-only session from
 * the cached profile and render cached data — and the moment connectivity
 * returns, tryRefresh() asks the service, and a 401 forces a login. See
 * AuthProvider's bootstrap and docs/plan/offline-capability/00-overview.md.
 *
 * Trade-off (accepted): a persistent profile + query cache means someone with
 * the machine can read the last-viewed data offline without authenticating.
 * No credential a script can read is left behind, so that data cannot be
 * parlayed into live account access. Exposure stays bounded by CACHE_BUSTER +
 * CACHE_MAX_AGE (a deploy or 24h drops it).
 *
 * ALL storage access goes through the safe* helpers: merely touching
 * window.{local,session}Storage throws SecurityError when site data is blocked
 * (Chromium "block all cookies", Firefox cookie blocking, sandboxed iframes) —
 * unguarded at module scope that would kill the whole bundle at import time.
 * Degraded mode without storage = in-memory session only, which is fine.
 */

import type { CurrentUser } from "@/auth/AuthProvider";
import { session } from "@/lib/api/adapters";
import { CACHE_BUSTER, CACHE_MAX_AGE } from "@/lib/query/persister";

let accessToken: string | null = null;

/** Where earlier builds kept the refresh token; only ever deleted now. */
const REFRESH_KEY = "backbone.refresh";
const USER_KEY = "backbone.user";
/** Where a backend with no refresh token keeps its access token (see `session.refresh`). */
const ACCESS_KEY = "backbone.access";
/** When the service's grace for a required two-factor switch-on ends (a date the sign-in answered). It is not a
 *  credential; it lives in session storage so the reminder survives the reload that mints the access token again,
 *  and it goes with the tab. */
const TWO_FACTOR_DUE_KEY = "backbone.twoFactorDue";
/** The grace end whose reminder the person closed: the reminder is shown once per sign-in, for the tab. */
const TWO_FACTOR_HIDDEN_KEY = "backbone.twoFactorDueHidden";
/** A backend with no refresh cookie cannot mint the access token again on reload, so the
 *  token itself is kept (also where it is traded for a new one, `refresh: "token"`). That is the
 *  cost of having no cookie: the token is readable by a script on the page, which is why the
 *  cookie flavour never does this. */
const keepsToken = session.refresh !== "cookie";

type WebStorage = "localStorage" | "sessionStorage";

/** Where the cached PROFILE lives — persistent, to survive a cold start and
 *  feed the offline bootstrap. Grants nothing without a credential. */
const PROFILE_STORE: WebStorage = "localStorage";

function safeGet(store: WebStorage, key: string): string | null {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}

function safeSet(store: WebStorage, key: string, value: string): void {
  try {
    window[store].setItem(key, value);
  } catch {
    /* storage blocked or quota exceeded — degrade to in-memory session */
  }
}

function safeRemove(store: WebStorage, key: string): void {
  try {
    window[store].removeItem(key);
  } catch {
    /* storage blocked — nothing to remove */
  }
}

// Earlier builds kept the refresh token in web storage. The cookie replaces
// it, and the service re-mints every session at that change anyway, so a
// stored copy is only something a script could read: delete it wherever it is.
safeRemove("sessionStorage", REFRESH_KEY);
safeRemove("localStorage", REFRESH_KEY);

export const tokenStore = {
  getAccess(): string | null {
    return accessToken ?? (keepsToken ? safeGet("localStorage", ACCESS_KEY) : null);
  },
  set(access: string) {
    accessToken = access;
    if (keepsToken) safeSet("localStorage", ACCESS_KEY, access);
  },
  /** Forget the access token only. The service turned the session down, but
   *  whether that is a revoked session or a browser with no cookie yet cannot
   *  be told apart here — the caller decides what else goes. */
  dropAccess() {
    accessToken = null;
    if (keepsToken) safeRemove("localStorage", ACCESS_KEY);
  },
  /** Cached profile for the OFFLINE bootstrap only — written on every
   *  successful /auth/me, read only when the refresh call fails with a
   *  network error (never on a real 401). The `permissions` Set is stored as an
   *  array (a Set doesn't survive JSON) and rehydrated on read.
   *
   *  The profile carries the user's roles + permission grants, so it rides the
   *  SAME staleness controls as the persisted query cache (CACHE_BUSTER +
   *  CACHE_MAX_AGE): a deploy or a >24h-old entry is discarded rather than
   *  rehydrating a stale RBAC set into `can()`. */
  getCachedUser(): CurrentUser | null {
    try {
      const raw = safeGet(PROFILE_STORE, USER_KEY);
      if (!raw) return null;
      const { permissions, _buster, _ts, ...rest } = JSON.parse(raw) as Omit<
        CurrentUser,
        "permissions"
      > & {
        permissions?: string[];
        _buster?: string;
        _ts?: number;
      };
      // Drop a profile from a previous build, or one past the cache max-age.
      if (_buster !== CACHE_BUSTER || typeof _ts !== "number" || Date.now() - _ts > CACHE_MAX_AGE) {
        safeRemove(PROFILE_STORE, USER_KEY);
        return null;
      }
      // A cached profile with no list stays without one: absent (the service sent none) is not empty.
      return {
        ...rest,
        permissions: Array.isArray(permissions) ? new Set(permissions) : undefined,
      } as CurrentUser;
    } catch {
      return null;
    }
  },
  /** The grace end the sign-in answered, kept for the tab so a reload still shows the reminder. */
  getTwoFactorDue(): string | null {
    return safeGet("sessionStorage", TWO_FACTOR_DUE_KEY);
  },
  /** Remember the grace end, or forget it (`null`: no grace runs, or two-factor is on). */
  setTwoFactorDue(dueAt: string | null) {
    if (dueAt) safeSet("sessionStorage", TWO_FACTOR_DUE_KEY, dueAt);
    else {
      safeRemove("sessionStorage", TWO_FACTOR_DUE_KEY);
      safeRemove("sessionStorage", TWO_FACTOR_HIDDEN_KEY);
    }
  },
  /** The grace end whose reminder was closed in this tab, or `null`. */
  getTwoFactorDueHidden(): string | null {
    return safeGet("sessionStorage", TWO_FACTOR_HIDDEN_KEY);
  },
  /** Remember that the reminder for this grace end was closed (or, with `null`, show it again). */
  setTwoFactorDueHidden(dueAt: string | null) {
    if (dueAt) safeSet("sessionStorage", TWO_FACTOR_HIDDEN_KEY, dueAt);
    else safeRemove("sessionStorage", TWO_FACTOR_HIDDEN_KEY);
  },
  setCachedUser(user: CurrentUser) {
    safeSet(
      PROFILE_STORE,
      USER_KEY,
      JSON.stringify({
        ...user,
        permissions: user.permissions ? [...user.permissions] : undefined,
        _buster: CACHE_BUSTER,
        _ts: Date.now(),
      }),
    );
  },
  /** Ends the local session AND drops the cached profile — a real logout must
   *  leave nothing for an offline bootstrap to resurrect. Sweeps both stores so
   *  a key written under an earlier storage split can't linger. The cookie is
   *  the service's to clear (POST /auth/logout). */
  clear() {
    accessToken = null;
    safeRemove("localStorage", ACCESS_KEY);
    safeRemove(PROFILE_STORE, USER_KEY);
    safeRemove("sessionStorage", REFRESH_KEY);
    safeRemove("localStorage", REFRESH_KEY);
    safeRemove("sessionStorage", USER_KEY);
    safeRemove("sessionStorage", TWO_FACTOR_DUE_KEY);
    safeRemove("sessionStorage", TWO_FACTOR_HIDDEN_KEY);
  },
};
