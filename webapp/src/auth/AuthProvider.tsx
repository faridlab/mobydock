import { notifications } from "@mantine/notifications";
import { onlineManager } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { applyAccountLocale } from "@/auth/accountLocale";
import { grantedPermissions } from "@/auth/actionPermissions";
import { useCallerGrants } from "@/auth/callerGrants";
import { claimDevice, forgetDeviceData } from "@/auth/deviceData";
import { redeemStartupHandover, takeStartupHandover } from "@/auth/handover";
import { holdsPermission, type Permission, type Role, runsModule } from "@/auth/rbac";
import { SESSION_REFUSED, sessionAllows } from "@/auth/sessionGate";
import { tokenStore } from "@/auth/tokenStore";
import {
  clearWorkspaces,
  joinPermissions,
  loadWorkspaces,
  useWorkspaceStore,
  workspacePermissions,
  workspacesOn,
} from "@/auth/workspace";
import { session } from "@/lib/api/adapters";
import {
  isSignedIn,
  isSignInChallenge,
  type SignInAnswer,
  type SignInChallenge,
  type TwoFactorSetup,
} from "@/lib/api/adapters/types";
import {
  ApiError,
  api,
  TOO_MANY_REQUESTS,
  TOO_MANY_REQUESTS_EVENT,
  TWO_FACTOR_ENROLLMENT_EVENT,
  toApiError,
  tryRefresh,
  withBackoff,
} from "@/lib/api/client";
import { AUTH_BYPASS } from "@/lib/config";
import { t } from "@/lib/i18n/core";
import { purgePersistedCache } from "@/lib/query/persister";
import { queryClient } from "@/lib/query/queryClient";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  /** First role, for display. The full list is `roles` — a person can hold
   *  more than one (a manager who is also HR), and losing the second half of
   *  that made the UI lie about what they could open. */
  role: Role;
  roles: Role[];
  /** Granted permission strings (`resource:action`), sourced from the backend. ABSENT when the service sent
   *  no list (an older service): a role-holder is then permitted everything. PRESENT but empty: nothing
   *  gated is permitted. See `holdsPermission`. */
  permissions?: ReadonlySet<string>;
  /** The modules (contexts) the store runs. Absent: the service sent none, and no module is filtered. */
  contexts?: string[];
  /** What the service said about the workspace with the session (`SessionProfile.facts`). */
  facts?: Record<string, unknown>;
  /** Whether the caller owns the store, for screens that differ for the owner. Absent: not sent. */
  isOwner?: boolean;
  /** False when the account has no role in this workspace any more (removed from the team). Absent: a member. */
  member?: false;
  /** The data scopes held (self / my_reports / my_org_unit / everyone).
   *  Enforcement stays server-side; these only let a screen SAY which lens it
   *  is showing, so a short list reads as a rule rather than a bug. */
  scopes?: string[];
  defaultScope?: string;
  /** The language saved on the account (null: none chosen). Absent when the backend keeps none, which is
   *  also how the Language menu knows there is no account to save to. */
  locale?: string | null;
}

/** Fetch the profile and map it to CurrentUser. Login doesn't return the user, so the profile
 *  is read once the token is stored. Every success also refreshes the cached profile used by the
 *  OFFLINE bootstrap (tokenStore). What the profile call is, and what it returns, belongs to the
 *  backend's session adapter. */
async function fetchCurrentUser(): Promise<CurrentUser> {
  // A burst of page loads can meet the service's rate limit on exactly this call; asking again after a short wait
  // keeps the session rather than reading the 429 as a refusal.
  const p = await withBackoff(() => session.profile(api));
  const user: CurrentUser = {
    id: p.id,
    name: p.name,
    email: p.email,
    role: p.roles[0] ?? "",
    roles: p.roles,
    // Absent stays absent: "the service sent no list" and "the list is empty" are different answers. Allowed
    // actions, where the service answers those, join the list through the product's mapping.
    permissions: (() => {
      const granted = grantedPermissions(p.permissions, p.actions);
      return granted ? new Set(granted) : undefined;
    })(),
    ...(p.contexts ? { contexts: p.contexts } : {}),
    ...(p.facts ? { facts: p.facts } : {}),
    ...(p.isOwner !== undefined ? { isOwner: p.isOwner } : {}),
    ...(p.member === false ? { member: false as const } : {}),
    scopes: p.scopes,
    defaultScope: p.defaultScope,
    locale: p.locale,
  };
  // An account the product does not let into this app (`setSessionGate`) is refused before anything of it is kept.
  if (!sessionAllows(user))
    throw new ApiError(403, t("auth.login.noAccess"), undefined, SESSION_REFUSED);
  applyAccountLocale(user.locale);
  claimDevice(user.id);
  tokenStore.setCachedUser(user);
  return user;
}

/** True when a `/auth/me` failure is NOT a session rejection: a status-0
 *  connectivity loss (offline), a rate limit (429: too many requests, which
 *  says nothing about the session) or a transient server error (5xx). Only
 *  any other 4xx means the server rejected the session — everything else is
 *  recoverable, so the session is kept and re-validated rather than wiped. */
function isTransientAuthError(err: unknown): boolean {
  const { status } = toApiError(err);
  return status === 0 || status === TOO_MANY_REQUESTS || status >= 500;
}

/**
 * The session used while AUTH_BYPASS is on. The permission list is left ABSENT
 * on purpose: `can()` reads "no list" as permissive, so nothing in the UI is
 * hidden and no permission taxonomy has to be invented here.
 */
const BYPASS_USER: CurrentUser = {
  id: "bypass-user",
  name: "Local Developer",
  email: "dev@localhost",
  role: "admin",
  roles: ["admin"],
};

interface AuthState {
  user: CurrentUser | null;
  status: "loading" | "authenticated" | "unauthenticated";
  /** `remember` asks for a refresh cookie that outlives the browser ("Keep me
   *  signed in"); without it the cookie is a session cookie. */
  login: (email: string, password: string, remember?: boolean) => Promise<SignInChallenge | null>;
  /**
   * The second step of a sign-in `login` answered with a challenge: a code from the app or a recovery code. Signs
   * the person in, or rejects with the service's refusal (wrong code, locked, step ended).
   */
  completeSignIn: (
    challenge: SignInChallenge,
    answer: SignInAnswer,
    remember?: boolean,
  ) => Promise<void>;
  /**
   * The first step of switching two-factor on to finish a sign-in an `enrolment` challenge holds: the secret and the
   * address an authenticator app reads. Rejects with the service's refusal (the step ended).
   */
  startSignInEnrolment: (challenge: SignInChallenge) => Promise<TwoFactorSetup>;
  /**
   * Confirms that switch-on with a code from the app. Answers the recovery codes, to show once, and `enter`, which
   * begins the session once they were put away (so the sign-in page stays until then).
   */
  confirmSignInEnrolment: (
    challenge: SignInChallenge,
    code: string,
  ) => Promise<{ recoveryCodes: string[]; enter: () => Promise<void> }>;
  /**
   * When the signed-in person must have switched two-factor on, as an ISO date-time, while the service's grace runs
   * (it said so at sign-in); null otherwise. Kept for the tab, so a reload keeps it; forgotten with the session and
   * once two-factor is switched on.
   */
  twoFactorDueAt: string | null;
  /** True once the service refused the signed-in person until they switch two-factor sign-in on. */
  twoFactorRequired: boolean;
  /** Says two-factor was switched on: the refusal is lifted and every screen reads its data again. */
  twoFactorEnrolled: () => void;
  logout: () => Promise<void>;
  /**
   * Begin, or refresh, the session a flow outside the sign-in form made: the token a handed-over flow returns (an
   * accepted invitation), or none to read the signed-in person's profile again (their grants changed on the
   * server). Throws when the profile cannot be read.
   */
  adopt: (token?: string) => Promise<void>;
  can: (permission: Permission) => boolean;
  /** True when the last session ended because the app refuses the account (`setSessionGate`); the sign-in page
   *  says so. Cleared by the next sign-in. */
  refused: boolean;
  /** Whether the store runs `module`. True when the service sent no contexts, or the
   *  module is unnamed. */
  runs: (module?: string) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [refused, setRefused] = useState(false);
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  // Kept for the tab (not the credential): the reload that restores the session through the cookie gets no
  // grace date from the service, so the reminder would be lost with it.
  const [twoFactorDueAt, setTwoFactorDueAt] = useState<string | null>(() =>
    tokenStore.getTwoFactorDue(),
  );
  useEffect(() => {
    tokenStore.setTwoFactorDue(twoFactorDueAt);
  }, [twoFactorDueAt]);

  // True while the session was restored OFFLINE from the cached profile and
  // hasn't been re-validated against the server yet (see the reconnect effect).
  const offlineSession = useRef(false);

  // The hand-over code leaves the address now, while this provider renders and before the router below it is
  // created, so the router never holds an address that still carries it.
  takeStartupHandover();

  // The ONE session-teardown path — every way a session ends funnels here so
  // no residue is left behind on a shared machine: the in-memory query cache
  // is cleared AND the persisted IndexedDB entry is deleted directly (an
  // immediate idb `del` of the running app's own key — apps sharing an origin
  // persist under different ones; relying on the persister's throttled mirror
  // of clear() loses the wipe if the tab closes within the throttle window).
  // What the person's work left in web storage goes with it (`forgetDeviceData`).
  // Stable (only setters/module imports), so effects can depend on it.
  const wipeSession = useCallback(() => {
    setTwoFactorRequired(false);
    setTwoFactorDueAt(null);
    setUser(null);
    setStatus("unauthenticated");
    queryClient.clear();
    void purgePersistedCache();
    forgetDeviceData();
  }, []);

  // Check the session on mount: if a valid token exists, fetch the profile.
  // Offline rule: a NETWORK failure (refresh "network" / status-0 /me) with a
  // cached profile restores the session from cache — only a server REJECTION
  // ("invalid" / real 4xx) ends it. Otherwise every offline reload would
  // bounce a valid session to /login.
  useEffect(() => {
    if (AUTH_BYPASS) {
      // No /auth/me — there is no backend to ask.
      setUser(BYPASS_USER);
      setStatus("authenticated");
      return;
    }
    let active = true;
    (async () => {
      // Opened from another workspace's admin with a hand-over code: trade it for this admin's own token first.
      // It replaces any session this browser held here (it may be another account's); a refused code leaves
      // that session as it was.
      const handedOver = await redeemStartupHandover();
      if (handedOver && tokenStore.getAccess() !== handedOver) {
        tokenStore.clear();
        queryClient.clear();
        void purgePersistedCache();
        tokenStore.set(handedOver);
      }
      // On page reload the in-memory access token is gone; the refresh token
      // is an httpOnly cookie the page cannot see, so the only way to know
      // whether a session exists is to ask. `/auth/me` skips the auto-refresh
      // hook, so swap tokens first.
      if (!tokenStore.getAccess()) {
        const result = await tryRefresh();
        if (result === "invalid") {
          // No session the service knows of. A reopened browser (the session
          // cookie died with it) is answered exactly like a revoked session, and
          // the two cannot be told apart here — so this is "not signed in", not
          // a teardown: go to /login and leave the cached profile and query
          // cache warm for the sign-in that follows. A session that ENDS while
          // in use still goes through the full wipe (auth:logout).
          if (active) {
            setUser(null);
            setStatus("unauthenticated");
          }
          return;
        }
        if (result === "network" || result === "busy") {
          // Unreachable (offline, or a 5xx), or busy (429). With a cached profile, restore a
          // read-only session: nothing is trusted that the cache didn't already
          // hold, mutations are blocked by the `online()` guard regardless, and
          // on reconnect the refresh is asked again — a 401 then forces a login,
          // so this can never silently become a credential-less ONLINE session.
          const cached = tokenStore.getCachedUser();
          if (active) {
            if (cached) {
              offlineSession.current = true;
              setUser(cached);
              setStatus("authenticated"); // offline session — re-validated on reconnect
            } else {
              setStatus("unauthenticated"); // never signed in on this device
            }
          }
          return;
        }
      }
      try {
        const me = await fetchCurrentUser();
        if (active) {
          setUser(me);
          setStatus("authenticated");
        }
      } catch (err) {
        if (!active) return;
        const cached = tokenStore.getCachedUser();
        if (isTransientAuthError(err) && cached) {
          // /me unreachable (offline) or a transient server error (5xx), not a
          // rejection — keep the session and re-validate on reconnect.
          offlineSession.current = true;
          setUser(cached);
          setStatus("authenticated");
        } else {
          if (toApiError(err).code === SESSION_REFUSED) {
            // A stored session of an account this app is not for: it is revoked (while its token is still there
            // to send), ended, and the sign-in page says why.
            try {
              await session.logout(api);
            } catch {
              /* gone already, or unreachable: the local session ends regardless */
            }
            if (!active) return;
            setRefused(true);
          }
          // /me REJECTED the session — a real 4xx (e.g. deactivated account).
          // Clear the credentials and cached profile too — otherwise a later
          // OFFLINE reload would resurrect this rejected session from the cache.
          tokenStore.clear();
          wipeSession();
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [wipeSession]);

  // Re-validate an offline-restored session the moment connectivity returns:
  // refresh + /me. A revoked token comes back "invalid" → the normal
  // auth:logout flow ends the session; transient failures stay offline-mode.
  useEffect(() => {
    return onlineManager.subscribe(async (online) => {
      if (!online || !offlineSession.current) return;
      offlineSession.current = false;
      const result = await tryRefresh();
      if (result === "invalid") {
        window.dispatchEvent(new Event("auth:logout"));
        return;
      }
      if (result === "network" || result === "busy") {
        offlineSession.current = true; // still unreachable or busy — try next reconnect
        return;
      }
      try {
        setUser(await fetchCurrentUser());
      } catch (err) {
        if (isTransientAuthError(err)) {
          offlineSession.current = true; // dropped/erroring again mid-validation
        } else {
          // /me REJECTED the re-validation with a real 4xx (deactivated
          // account, revoked role): end the session — same rule as bootstrap.
          tokenStore.clear();
          window.dispatchEvent(new Event("auth:logout"));
        }
      }
    });
  }, []);

  // Mirror the session's grants into the store the GENERIC engine reads. The
  // engine's field/column/section builders are plain functions that cannot
  // reach this context (see src/auth/callerGrants.ts), so they ask
  // `callerHolds` — which answers from this copy. The store subscription also
  // re-derives whatever those builders produced whenever the grants change.
  // The current workspace's own grants (its role's permissions or allowed actions) join the session's, so every gate
  // follows the role held in the workspace that is open. Without the context, or where it says nothing, nothing joins.
  const workspaceGrants = useWorkspaceStore((st) => st.grants);
  const permissions = useMemo(
    () => joinPermissions(user?.permissions, workspacePermissions(workspaceGrants)),
    [user?.permissions, workspaceGrants],
  );

  // The person's workspaces are read once they are known, and forgotten with the session.
  const userId = user?.id;
  useEffect(() => {
    if (!workspacesOn()) return;
    if (status === "authenticated" && userId) void loadWorkspaces(api, userId);
    else if (status === "unauthenticated") clearWorkspaces();
  }, [status, userId]);

  useEffect(() => {
    useCallerGrants
      .getState()
      .setGrants(
        user
          ? { roles: user.roles, permissions, contexts: user.contexts, facts: user.facts }
          : null,
      );
  }, [user, permissions]);

  // Say once, calmly, that the service is refusing for now because too many requests came: every refused request
  // announces it, so the notice has one id and is shown again rather than stacked.
  useEffect(() => {
    const handler = () =>
      notifications.show({
        id: "too-many-requests",
        color: "yellow",
        message: t("errors.api.tooManyRequests"),
      });
    window.addEventListener(TOO_MANY_REQUESTS_EVENT, handler);
    return () => window.removeEventListener(TOO_MANY_REQUESTS_EVENT, handler);
  }, []);

  // The service refuses the person until two-factor is on (their role needs it): the shell shows the way there.
  useEffect(() => {
    const handler = () => setTwoFactorRequired(true);
    window.addEventListener(TWO_FACTOR_ENROLLMENT_EVENT, handler);
    return () => window.removeEventListener(TWO_FACTOR_ENROLLMENT_EVENT, handler);
  }, []);

  // Listen for forced-logout events from the api client (refresh rejected).
  useEffect(() => {
    const handler = () => wipeSession();
    window.addEventListener("auth:logout", handler);
    return () => window.removeEventListener("auth:logout", handler);
  }, [wipeSession]);

  async function login(
    email: string,
    password: string,
    remember = false,
  ): Promise<SignInChallenge | null> {
    if (AUTH_BYPASS) {
      // Any credentials succeed — the form is still worth being able to drive
      // for design work, it just has nothing to authenticate against.
      setUser(BYPASS_USER);
      setStatus("authenticated");
      return null;
    }
    setRefused(false);
    // The session adapter knows the backend's sign-in call and where the token is in its answer; an account with
    // two-factor on gets a challenge instead, and no credential until it is answered.
    let result: Awaited<ReturnType<typeof session.login>>;
    try {
      result = await session.login(api, email, password, remember);
    } catch (err) {
      throw toApiError(err);
    }
    if (isSignInChallenge(result)) return result;
    await begin(isSignedIn(result) ? result.token : result);
    // A new sign-in is a new reminder, even for the same grace date.
    tokenStore.setTwoFactorDueHidden(null);
    setTwoFactorDueAt(isSignedIn(result) ? (result.twoFactorDueAt ?? null) : null);
    return null;
  }

  async function startSignInEnrolment(challenge: SignInChallenge): Promise<TwoFactorSetup> {
    if (!session.enrolAtSignIn) throw new ApiError(501, t("auth.login.failed"));
    try {
      return await session.enrolAtSignIn.start(api, challenge);
    } catch (err) {
      throw toApiError(err);
    }
  }

  async function confirmSignInEnrolment(
    challenge: SignInChallenge,
    code: string,
  ): Promise<{ recoveryCodes: string[]; enter: () => Promise<void> }> {
    if (!session.enrolAtSignIn) throw new ApiError(501, t("auth.login.failed"));
    let done: { token: string; recoveryCodes: string[] };
    try {
      done = await session.enrolAtSignIn.confirm(api, challenge, code);
    } catch (err) {
      throw toApiError(err);
    }
    return { recoveryCodes: done.recoveryCodes, enter: () => begin(done.token) };
  }

  async function completeSignIn(
    challenge: SignInChallenge,
    answer: SignInAnswer,
    remember = false,
  ): Promise<void> {
    if (!session.completeSignIn) throw new ApiError(501, t("auth.login.failed"));
    let token: string;
    try {
      token = await session.completeSignIn(api, challenge, answer, remember);
    } catch (err) {
      throw toApiError(err);
    }
    await begin(token);
  }

  /** Keeps a token a sign-in just issued and reads the person it belongs to; the profile is read afterwards. */
  async function begin(accessToken: string): Promise<void> {
    try {
      tokenStore.set(accessToken);
      setUser(await fetchCurrentUser());
      setTwoFactorRequired(false);
      setStatus("authenticated");
    } catch (err) {
      const refusal = toApiError(err);
      if (refusal.code === SESSION_REFUSED) {
        // Signed in, but not to an account this app is for: the token just issued is revoked and dropped.
        try {
          await session.logout(api);
        } catch {
          /* gone already, or unreachable: the local session ends regardless */
        }
        tokenStore.clear();
        wipeSession();
      }
      throw refusal;
    }
  }

  function twoFactorEnrolled() {
    setTwoFactorRequired(false);
    setTwoFactorDueAt(null);
    void queryClient.invalidateQueries();
  }

  async function adopt(token?: string) {
    try {
      if (token) tokenStore.set(token);
      setUser(await fetchCurrentUser());
      setStatus("authenticated");
    } catch (err) {
      const refusal = toApiError(err);
      if (refusal.code === SESSION_REFUSED) {
        tokenStore.clear();
        wipeSession();
        setRefused(true);
      }
      throw refusal;
    }
  }

  async function logout() {
    // Ask the service to revoke the session and clear the cookie first — the
    // page cannot delete an httpOnly cookie itself, so without this the next
    // reload would sign straight back in. Best effort: offline or refused, the
    // local session still ends.
    if (!AUTH_BYPASS) {
      try {
        await session.logout(api);
      } catch {
        /* unreachable or already gone — sign out locally regardless */
      }
    }
    tokenStore.clear();
    wipeSession();
  }

  function can(permission: Permission): boolean {
    if (!user) return false;
    // Backend is the real authority, and it sends each caller's effective permissions. A list that is
    // present decides alone (empty: nothing granted); only a session from a service too old to send
    // any list stays permissive for a role-holder. See `holdsPermission`.
    return holdsPermission(user.roles, permissions, permission);
  }

  function runs(module?: string): boolean {
    return runsModule(user?.contexts, module);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        status,
        login,
        completeSignIn,
        startSignInEnrolment,
        confirmSignInEnrolment,
        twoFactorDueAt,
        twoFactorRequired,
        twoFactorEnrolled,
        logout,
        adopt,
        can,
        runs,
        refused,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

/**
 * RBAC gate for the UI. Hides an element when the user lacks the permission.
 *   <Can permission="user:write"><Button>Add</Button></Can>
 */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { can } = useAuth();
  return <>{can(permission) ? children : fallback}</>;
}
