import { isHTTPError, type KyInstance } from "ky";
import { camelToSnake, snakeToCamel } from "@/lib/casing";
import type {
  SessionAdapter,
  SessionProfile,
  SignedIn,
  SignInAnswer,
  SignInChallenge,
  TwoFactorAdapter,
  TwoFactorCodes,
  WireAdapter,
} from "./types";

/**
 * The Backbone backend: the wire the generated clients already speak, plus the casing
 * bridge (the webapp is snake_case, the API camelCase).
 *
 * Conversion is SHALLOW by design: it rewrites only an entity object's own keys and never
 * recurses into values. That keeps the contents of JSON blob columns (`metadata`,
 * `tier_pricing`, …) exactly as the backend stores them, with no denylist to maintain. The
 * trade-off: a hydrated relation object (`?include=provider`) stays camelCase, so its label
 * is read with a camelCase key in `<entity>Includes` (e.g. `businessName`).
 */

export function convertKeys(value: unknown, key: (k: string) => string): unknown {
  // Map over a list of rows, then convert each row's own keys (values verbatim).
  if (Array.isArray(value)) return value.map((v) => convertKeys(v, key));
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[key(k)] = v;
    return out;
  }
  return value;
}

/**
 * Whether the wire bridges casing: `bridge` (the default) for a service that speaks camelCase, `none` for one that
 * speaks snake_case end to end, whose request bodies and `data` must pass through exactly as written.
 */
export type BackboneCasing = "bridge" | "none";

let casing: BackboneCasing = "bridge";

/**
 * Turn the casing bridge off (`"none"`) for a service whose bodies are snake_case end to end, or back on
 * (`"bridge"`, the default). With `"none"` the wire changes nothing: a request body and a response's `data` reach
 * their reader byte for byte.
 */
export function setBackboneCasing(next: BackboneCasing): void {
  casing = next;
}

/** The casing the wire uses now. */
export const backboneCasing = (): BackboneCasing => casing;

export const backboneWire: WireAdapter = {
  name: "backbone",
  credentials: "include",

  request({ url, init }) {
    if (casing === "none" || typeof init.body !== "string") return { url, init };
    try {
      const camel = convertKeys(JSON.parse(init.body), snakeToCamel);
      return { url, init: { ...init, body: JSON.stringify(camel) } };
    } catch {
      return { url, init }; // body isn't JSON — send as-is
    }
  },

  // Read the body ONCE (no `res.clone()`, which buffers a second full copy of every
  // successful payload on the hot list path) and rebuild the Response from the text.
  async response(res) {
    // No bridge: the response is handed on untouched, not even read and rebuilt.
    if (casing === "none") return res;
    const text = await res.text();
    const headers = new Headers(res.headers);
    headers.delete("content-length"); // body length may change after transform
    try {
      const body = JSON.parse(text) as Record<string, unknown>;
      // Only the entity payload (`data`) carries field keys; leave the envelope.
      if (body && typeof body === "object" && "data" in body) {
        body.data = convertKeys(body.data, camelToSnake);
      }
      return new Response(JSON.stringify(body), {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    } catch {
      // Not JSON (or empty): hand the body back unchanged. `text || null` keeps null-body
      // statuses (204/304) valid: `new Response("", {status:204})` throws.
      return new Response(text || null, {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    }
  },
};

/**
 * Shape of the profile answer, snake_case: the full UserResponse of `GET /api/v1/auth/me`, or the slimmer
 * `{id, display_name, email_masked}` a service gives at a profile path of its own (`setBackboneProfilePath`).
 */
interface MeResponse {
  id: string;
  username?: string | null;
  email?: string | null;
  /** The address with its local part hidden, where the service never sends the full one. */
  email_masked?: string | null;
  full_name?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  roles?: string[];
  /** Optional flat permission list; absent until the backend wires it. */
  permissions?: string[];
  scopes?: string[];
  default_scope?: string;
  is_active?: boolean;
  email_verified?: boolean;
}

const trimSlashes = (path: string) => path.replace(/^\/+|\/+$/g, "");

/**
 * Where the service mounts sapiens' gated public auth router, relative to the API base: the sign-in calls
 * (`/login`, `/login/mfa*`), the cookie refresh (`/refresh`) and `/logout` all go there. A host may mount it
 * elsewhere than the default: `setBackboneSignInBase("auth")`.
 */
let signInBase = "api/v1/auth";

/** Point the auth router's calls (`/login`, `/login/mfa*`, `/refresh`, `/logout`) at the path the service mounts it under. */
export function setBackboneSignInBase(base: string): void {
  signInBase = trimSlashes(base);
}

/** Where the signed-in person's profile is read, relative to the API base. */
let profilePath = "api/v1/auth/me";

/**
 * Read the profile from a path of the service's own (`setBackboneProfilePath("v1/me")`). The answer may be the
 * full UserResponse or `{id, display_name, email_masked}`; roles and permissions stay absent when it names none.
 */
export function setBackboneProfilePath(path: string): void {
  profilePath = trimSlashes(path);
}

/** Where the service mounts sapiens' self-service two-factor router (`/mfa*`), or null when it offers none. */
let twoFactorBase: string | null = null;
/** The adapter built for `twoFactorBase`, kept so every read of `session.twoFactor` answers the same object. */
let twoFactorAdapter: { base: string; adapter: TwoFactorAdapter } | null = null;

/**
 * Offer the person's own two-factor settings, over sapiens' self-service router mounted at `base`
 * (`setBackboneTwoFactorBase("v1/me")` for `/v1/me/mfa*`). Without it the account page shows no two-factor section.
 */
export function setBackboneTwoFactorBase(base: string | null): void {
  twoFactorBase = base === null ? null : trimSlashes(base);
}

/** Whether the forgotten-password calls are offered: off by default, so the page keeps its plain notice. */
let passwordResetOn = false;

/**
 * Offer the forgotten-password pages over sapiens' public auth router (`/forgot-password`, `/reset-password` under
 * the sign-in base): the service mails a six-digit code, so the pages run in their emailed-code mode. Off by default.
 */
export function setBackbonePasswordReset(on: boolean): void {
  passwordResetOn = on;
}

/** sapiens' forgotten-password calls: a code is mailed, then redeemed for the address it was mailed to. */
const sapiensPasswordReset = {
  async forgotPassword(http: KyInstance, email: string): Promise<void> {
    // The same 200 for every address, with or without an account.
    await http.post(`${signInBase}/forgot-password`, { json: { email: email.trim() } });
  },
  async resetPassword(
    http: KyInstance,
    body: { token: string; email: string; password: string; passwordConfirmation: string },
  ): Promise<void> {
    // The code travels as `token`; a wrong, expired or used code and an unknown address are the same 400.
    await http.post(`${signInBase}/reset-password`, {
      json: {
        email: body.email.trim(),
        token: body.token,
        new_password: body.password,
        confirm_password: body.passwordConfirmation,
      },
    });
  },
};

/** The codes backbone-sapiens refuses the sign-in steps with (docs/two-factor.md, "Refusals"). */
const SAPIENS_TWO_FACTOR_CODES: TwoFactorCodes = {
  invalid: "MFA_CODE_INVALID",
  locked: "MFA_DEVICE_LOCKED",
  expired: "MFA_CHALLENGE_INVALID",
  enrollmentRequired: "MFA_ENROLMENT_REQUIRED",
};

/** A completed sign-in's answer. The gated public router writes `access_token`; an older login wrote `accessToken`. */
interface TokenAnswer {
  access_token?: string;
  accessToken?: string;
  mfa_enrolment_due_at?: string;
}

function tokenOf(res: TokenAnswer): string {
  const token = res.access_token ?? res.accessToken;
  if (typeof token !== "string" || !token)
    throw new Error("the sign-in answer carries no access token");
  return token;
}

function challengeOf(
  kind: SignInChallenge["kind"],
  token: string,
  expiresIn?: number,
): SignInChallenge {
  return {
    kind,
    challenge: token,
    ...(typeof expiresIn === "number"
      ? { expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() }
      : {}),
  };
}

/** The enrolment challenge a `403 MFA_ENROLMENT_REQUIRED` carries, or null for any other refusal. */
function enrolmentChallenge(body: unknown): SignInChallenge | null {
  const held = body as { code?: unknown; mfa_token?: unknown; expires_in?: unknown } | null;
  if (
    held?.code !== SAPIENS_TWO_FACTOR_CODES.enrollmentRequired ||
    typeof held.mfa_token !== "string"
  )
    return null;
  return challengeOf(
    "enrolment",
    held.mfa_token,
    typeof held.expires_in === "number" ? held.expires_in : undefined,
  );
}

/** The second step's proof on the wire: an app code, or a backup code (sapiens' name for a recovery code). */
function proofOf(answer: SignInAnswer): { code: string } | { backup_code: string } {
  return "code" in answer ? { code: answer.code } : { backup_code: answer.recoveryCode };
}

export const backboneSession: SessionAdapter = {
  name: "backbone",
  refresh: "cookie",

  // Login returns only tokens (camelCase, no user). The raw client skips the casing bridge,
  // so the response keys arrive camelCase as the backend sends them. The refresh token is not
  // in the body: the service sets it as an httpOnly cookie on this response. The page cannot
  // choose that cookie's lifetime, so "Keep me signed in" travels with the credentials:
  // remember_me asks for a cookie that outlives the browser, otherwise it is a session cookie.
  //
  // Two-factor sign-in (backbone-sapiens 0.19, docs/two-factor.md): an account with an authenticator gets
  // `{mfa_required, mfa_token, expires_in}` and no token; one the host's policy holds until it enrols gets
  // `403 {code: MFA_ENROLMENT_REQUIRED, mfa_token, expires_in}`; one inside the policy's grace gets its token with
  // `mfa_enrolment_due_at` beside it. The `mfa_token` is a credential for five (or ten) minutes: kept in memory by
  // the sign-in page only, never stored or logged.
  async login(http, email, password, remember): Promise<string | SignInChallenge | SignedIn> {
    let res: TokenAnswer & { mfa_required?: boolean; mfa_token?: string; expires_in?: number };
    try {
      res = await http
        .post(`${signInBase}/login`, { json: { email, password, remember_me: remember } })
        .json();
    } catch (err) {
      const held =
        isHTTPError(err) && err.response.status === 403 ? enrolmentChallenge(err.data) : null;
      if (held) return held;
      throw err;
    }
    if (res.mfa_required === true && typeof res.mfa_token === "string") {
      return challengeOf("two-factor", res.mfa_token, res.expires_in);
    }
    const token = tokenOf(res);
    return res.mfa_enrolment_due_at
      ? { kind: "signed-in", token, twoFactorDueAt: res.mfa_enrolment_due_at }
      : token;
  },

  async completeSignIn(http, challenge, answer) {
    const res = await http
      .post(`${signInBase}/login/mfa`, {
        json: { mfa_token: challenge.challenge, ...proofOf(answer) },
      })
      .json<TokenAnswer>();
    return tokenOf(res);
  },

  enrolAtSignIn: {
    async start(http, challenge) {
      const res = await http
        .post(`${signInBase}/login/mfa/enrolment`, { json: { mfa_token: challenge.challenge } })
        .json<{ secret: string; otpauth_url: string }>();
      return { secret: res.secret, otpauthUrl: res.otpauth_url };
    },
    async confirm(http, challenge, code) {
      const res = await http
        .post(`${signInBase}/login/mfa/enrolment/confirm`, {
          json: { mfa_token: challenge.challenge, code },
        })
        .json<TokenAnswer & { backup_codes?: string[] }>();
      return { token: tokenOf(res), recoveryCodes: res.backup_codes ?? [] };
    },
  },

  twoFactorCodes: SAPIENS_TWO_FACTOR_CODES,

  refreshPath: () => `${signInBase}/refresh`,

  // The forgotten-password calls exist only once a product turns them on (`setBackbonePasswordReset(true)`).
  get passwordReset() {
    return passwordResetOn ? ("code" as const) : undefined;
  },
  get forgotPassword() {
    return passwordResetOn ? sapiensPasswordReset.forgotPassword : undefined;
  },
  get resetPassword() {
    return passwordResetOn ? sapiensPasswordReset.resetPassword : undefined;
  },

  get twoFactor() {
    if (twoFactorBase === null) return undefined;
    // One adapter per base, not a new one per read: a screen that lists the adapter among its effect inputs
    // (the account page's two-factor panel) would otherwise read the settings again after every render, forever.
    if (twoFactorAdapter?.base !== twoFactorBase) {
      twoFactorAdapter = { base: twoFactorBase, adapter: sapiensTwoFactor(twoFactorBase) };
    }
    return twoFactorAdapter.adapter;
  },

  async profile(http): Promise<SessionProfile> {
    const me = await http.get(profilePath).json<MeResponse>();
    const email = me.email || me.email_masked || "";
    return {
      id: me.id,
      name: me.full_name || me.display_name || me.username || email,
      email,
      roles: me.roles ?? [],
      // Absent stays absent (an empty list would read as "holds nothing").
      permissions: me.permissions,
      scopes: me.scopes,
      defaultScope: me.default_scope,
    };
  },

  async logout(http) {
    await http.post(`${signInBase}/logout`, { timeout: 5_000 });
  },
};

/**
 * The signed-in person's own two-factor settings over sapiens' self-service router (docs/two-factor.md,
 * "Self-service"): `GET /mfa`, `POST /mfa/enrolment`, `/mfa/enrolment/confirm`, `/mfa/backup-codes/regenerate` and
 * `/mfa/disable`. sapiens asks for no password before any of them: the bearer token and a current code (or a backup
 * code, to switch off) are the proof, so `passwordFree` is set and the account page asks for none.
 */
function sapiensTwoFactor(base: string): TwoFactorAdapter {
  return {
    codes: SAPIENS_TWO_FACTOR_CODES,
    passwordFree: true,
    async status(http) {
      const res = await http
        .get(`${base}/mfa`)
        .json<{ enrolled?: boolean; backup_codes_remaining?: number }>();
      return {
        enabled: res.enrolled === true,
        // sapiens does not say when it was switched on.
        confirmedAt: null,
        recoveryCodesLeft: res.enrolled === true ? (res.backup_codes_remaining ?? 0) : 0,
      };
    },
    async enable(http) {
      const res = await http
        .post(`${base}/mfa/enrolment`, { json: {} })
        .json<{ secret: string; otpauth_url: string }>();
      return { secret: res.secret, otpauthUrl: res.otpauth_url };
    },
    async confirm(http, code) {
      const res = await http
        .post(`${base}/mfa/enrolment/confirm`, { json: { code } })
        .json<{ backup_codes?: string[] }>();
      return res.backup_codes ?? [];
    },
    async disable(http, input) {
      await http.post(`${base}/mfa/disable`, { json: proofOf(input) });
    },
    async regenerateRecoveryCodes(http, input) {
      const res = await http
        .post(`${base}/mfa/backup-codes/regenerate`, { json: { code: input.code } })
        .json<{ backup_codes?: string[] }>();
      return res.backup_codes ?? [];
    },
  };
}
