import ky, {
  type AfterResponseHook,
  type BeforeErrorHook,
  type BeforeRequestHook,
  HTTPError,
  isHTTPError,
  isNetworkError,
  isTimeoutError,
} from "ky";
import { endsSession, noteSessionEnded } from "@/auth/sessionEnded";
import { tokenStore } from "@/auth/tokenStore";
import { CrudApiError } from "@/generated/shared/crud/BaseCrudApiClient";
import { session, wire } from "@/lib/api/adapters";
import { twoFactorCodesOf } from "@/lib/api/adapters/types";
import { withoutRuleNames } from "@/lib/errorText";
import { getLocale, t } from "@/lib/i18n/core";
import {
  codedFieldErrors,
  fieldErrorsFromMessage,
  fieldErrorsFromViolations,
  type Violation,
} from "./fieldErrors";
import { refusalText, serverRuleText, serverSentenceText } from "./serverSentences";

/**
 * Where the API lives. Empty means this page's own origin: the deployed image
 * is served on the tenant's host beside the API, so the host names the tenant.
 * It is the origin, not "": an empty prefix would resolve each call against the
 * page, sending a call made from a nested route such as `/app/login` to `/app/api/v1/…`.
 */
const configuredBase = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL =
  configuredBase === "" ? window.location.origin : (configuredBase ?? "http://localhost:8080");

/**
 * Normalized CRUD error so the UI doesn't need to know the raw shape of
 * ky/HTTPError. Every query/mutation hook throws this type.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors?: Record<string, string>,
    /** The service's stable name for the refusal (`invitation_expired`), when it sends one. */
    public code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Turn a raw backend/Postgres error string into something a user can act on.
 * The backbone repository surfaces DB driver errors verbatim (e.g. "duplicate
 * key value violates unique constraint ..."), which is noise in a toast. Map the
 * common constraint failures to plain language; fall through to the original
 * message for anything unrecognized.
 */
export function humanizeApiError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("duplicate key") || m.includes("unique constraint")) {
    return t("errors.api.duplicate");
  }
  if (m.includes("foreign key constraint")) {
    return t("errors.api.reference");
  }
  if (m.includes("not-null") || m.includes("violates not-null")) {
    return t("errors.api.notNull");
  }
  // A refused rule names itself by its identifier; say it in words instead.
  return withoutRuleNames(message);
}

/**
 * Outcome of a refresh attempt. The distinction matters for offline support:
 * - "invalid"  — the server REJECTED the token (HTTP error) → real logout.
 * - "network"  — the server was unreachable (offline/timeout) → tokens are
 *   KEPT and the session continues from cached data; refresh retries on
 *   reconnect (AuthProvider). Treating this as "invalid" was the bug that
 *   logged users out on every offline reload.
 * - "busy"     — the server answered 429 (too many requests) even after
 *   waiting and asking again → tokens are KEPT: a rate limit says nothing
 *   about the session, and reading it as a rejection signed people out after
 *   a burst of page loads.
 */
export type RefreshResult = "ok" | "invalid" | "network" | "busy";

/** The status a service answers when one caller sent too many requests in a while. */
export const TOO_MANY_REQUESTS = 429;

/** Whether a thrown value is a service's "too many requests" answer. */
export function isRateLimited(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === TOO_MANY_REQUESTS;
  return isHTTPError(err) && err.response.status === TOO_MANY_REQUESTS;
}

/**
 * The waits before each new try after a 429. A shorter `Retry-After` is honoured; a longer one is not waited out:
 * Laravel sends the seconds until its whole minute resets (often 30 or more), and a page held blank that long reads
 * as broken. After the last try the session carries on from what it knows, and the next page load asks again.
 */
let backoffDelays: readonly number[] = [1_000, 2_000, 4_000];

/** Change the waits between tries after a 429 (a test seam; `[]` asks once only). */
export function setBackoffDelays(delays: readonly number[]): void {
  backoffDelays = delays;
}

/** How long the service asked the caller to wait, from `Retry-After` in seconds, or undefined. */
function retryAfterMs(err: unknown): number | undefined {
  if (!isHTTPError(err)) return undefined;
  const seconds = Number(err.response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1_000 : undefined;
}

/**
 * Ask `call` again, after a wait, while the service answers 429: one, two, then four seconds, or sooner when
 * `Retry-After` says so. Any other failure, and the last 429, is thrown as it came. For the calls a session
 * stands on (the token trade, the profile), where giving up on a busy moment would sign the person out.
 */
export async function withBackoff<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      const delay = backoffDelays[attempt];
      if (!isRateLimited(err) || delay === undefined) throw err;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(retryAfterMs(err) ?? delay, delay)),
      );
    }
  }
}

/**
 * Tell the page the service is refusing for now because too many requests came (the shell shows one calm notice,
 * however many requests were refused). Dispatched on `window` so this module needs no UI of its own.
 */
export const TOO_MANY_REQUESTS_EVENT = "api:too-many-requests";
function announceTooManyRequests(): void {
  window.dispatchEvent(new Event(TOO_MANY_REQUESTS_EVENT));
}

/**
 * Tell the page the service refuses the signed-in person until they switch two-factor sign-in on (their role needs
 * it). The session listens and shows the screen that leads them through it, in place of the app.
 */
export const TWO_FACTOR_ENROLLMENT_EVENT = "api:two-factor-enrollment-required";
function announceTwoFactorEnrollment(): void {
  window.dispatchEvent(new Event(TWO_FACTOR_ENROLLMENT_EVENT));
}

/** The stable code a thrown ky error's body names, at the top (`{ code }`) or under `error` (`{ error: { code } }`). */
function refusalCodeOf(err: unknown): string | undefined {
  if (!isHTTPError(err)) return undefined;
  const data = err.data as { code?: unknown; error?: { code?: unknown } } | undefined;
  if (typeof data?.code === "string") return data.code;
  return typeof data?.error?.code === "string" ? data.error.code : undefined;
}

// Avoid multiple parallel refreshes: keep the in-flight promise.
let refreshing: Promise<RefreshResult> | null = null;

/**
 * Mint a new access token from the refresh cookie. Used by the 401 hook AND at
 * bootstrap (page reload: the in-memory access token is gone, the httpOnly
 * cookie is not). `/auth/me` deliberately skips the auto-refresh hook, so the
 * session must be restored explicitly before fetching the profile.
 *
 * The page cannot read the cookie, so it cannot know whether one exists: it
 * asks, and a 401 is the answer "no session". The call carries no body — the
 * service refuses one on the cookie lane — and the service rotates the cookie
 * on every success.
 */
/** The cookie lane: the service reads its httpOnly refresh cookie and answers a new access token. */
async function cookieRefresh(): Promise<unknown> {
  const path = session.refreshPath?.() ?? "api/v1/auth/refresh";
  const res = await ky
    .post(`${API_BASE_URL}/${path}`, {
      credentials: "include",
      hooks: { beforeRequest: [injectTenant] },
    })
    .json<{ accessToken?: unknown; access_token?: unknown }>();
  // An older service answers `accessToken`; a gated sapiens auth router answers `access_token`.
  return res?.access_token ?? res?.accessToken;
}

/**
 * The token lane (`refresh: "token"`): the kept access token, sent as the bearer, is traded for a new one. With no
 * token to trade there is no session; the raw ky instance skips the 401 hook, so a refused trade ends here.
 */
async function exchangeToken(): Promise<string> {
  const current = tokenStore.getAccess();
  if (!current || !session.exchange) throw new Error("no access token to trade");
  const http = ky.create({
    prefix: API_BASE_URL,
    credentials: wire.credentials,
    headers: { Authorization: `Bearer ${current}` },
    hooks: { beforeRequest: [injectTenant] },
  });
  return session.exchange(http, current);
}

export async function tryRefresh(): Promise<RefreshResult> {
  // A backend with no refresh token (a long-lived bearer token) has no session to mint again:
  // a 401 there is the end of the session, not something a refresh can repair.
  if (session.refresh === "none") return "invalid";
  if (!refreshing) {
    refreshing = (async () => {
      try {
        // The raw ky call skips the casing bridge (the response arrives
        // camelCase) and the shared hooks, so two things are named here: the
        // cookie, through `credentials`, and the tenant — without it a dev
        // machine (tenant from VITE_TENANT_SLUG, not the host) is answered 401
        // and every reload signed the user out.
        const next = await withBackoff(() =>
          session.refresh === "token" ? exchangeToken() : cookieRefresh(),
        );
        // A 200 without a token is not a session: without this check the
        // bootstrap would carry on with no bearer and read the next 401 as a
        // session rejection.
        if (typeof next !== "string" || !next) {
          throw new Error("refresh answered without an access token");
        }
        tokenStore.set(next);
        return "ok";
      } catch (err) {
        // Still too many requests after waiting: the token is fine, the
        // service is only busy with this caller. Keep everything.
        if (isRateLimited(err)) {
          announceTooManyRequests();
          return "busy";
        }
        // The server was genuinely unreachable, timed out, or answered a
        // 5xx (restarting, gateway blip) → keep tokens and stay in the
        // offline session; refresh retries on reconnect. Treating a 5xx as
        // "invalid" was a forced logout on every deploy blip — the session
        // was fine, only the server wasn't. Same rule as isTransientAuthError
        // on the /me path. Anything else — a real 4xx, or a malformed-200
        // that fails JSON parsing — means we DID reach the server but the
        // session is unusable, so drop the access token rather than get stuck
        // pseudo-authed. The cached profile is the caller's call: a reopened
        // browser with no cookie is answered 401 too, and that is not a reason
        // to throw away the warm profile the next sign-in will use. ky wraps a failed fetch in NetworkError only when
        // the message matches one of its known per-runtime strings;
        // unrecognized runtimes fall through unwrapped, so treat a bare
        // fetch TypeError as network too.
        if (
          isTimeoutError(err) ||
          isNetworkError(err) ||
          err instanceof TypeError ||
          (isHTTPError(err) && err.response.status >= 500)
        ) {
          return "network";
        }
        // A service that ends a session for a reason worth saying (an idle limit) names it in the refusal:
        // the sign-in page says it.
        const code = refusalCodeOf(err);
        if (endsSession(code)) noteSessionEnded(code as string);
        tokenStore.dropAccess();
        return "invalid";
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

/**
 * Auth hooks (inject JWT, refresh on 401, normalize errors) shared by both
 * `api` (prefix) and `generatedHttp` (absolute URLs from generated code).
 */
const injectAuth: BeforeRequestHook = ({ request }) => {
  const token = tokenStore.getAccess();
  if (token) request.headers.set("Authorization", `Bearer ${token}`);
};

/**
 * Name the tenant the request speaks for.
 *
 * The API resolves a tenant from the request host — a subdomain of the product
 * domain, or an entry in the custom-domain map. Neither exists on `localhost`,
 * so every call from a dev machine is refused before it reaches a route, with
 * `404 unknown_tenant`. That reads like a missing endpoint and is not one.
 *
 * `VITE_TENANT_SLUG` names the tenant explicitly for exactly that case. Leave it
 * unset anywhere the host already identifies the tenant — production included —
 * and this hook does nothing. A caller that sets the header itself keeps it.
 */
const injectTenant: BeforeRequestHook = ({ request }) => {
  const slug = import.meta.env.VITE_TENANT_SLUG;
  if (slug && !request.headers.has("x-tenant-slug")) {
    request.headers.set("x-tenant-slug", slug);
  }
};

/**
 * Tell the service the language the interface speaks, on every call, so what it words itself (a list's names, a
 * refusal's message, a theme's description) comes back in that language. A service that does not read the header
 * ignores it; a caller that sets `Accept-Language` itself keeps it. The interface's language is the person's own
 * choice (`chooseLocale`) or the product's, not the browser's, so it is stated rather than left to the browser.
 */
const injectLanguage: BeforeRequestHook = ({ request }) => {
  if (!request.headers.has("Accept-Language")) {
    request.headers.set("Accept-Language", getLocale());
  }
};

const refreshOn401: AfterResponseHook = async ({ request, response, retryCount }) => {
  // 401 -> try refreshing once, then retry the original request. A 401 on the
  // retry itself is the answer for the new token too, so it is handed back.
  if (response.status === 401 && retryCount === 0 && !request.url.includes("/auth/")) {
    const result = await tryRefresh();
    if (result === "ok") {
      // `request` is the copy ky keeps for a retry (see `retryOnlyOnRequest`),
      // its body unread. Re-sending the request that was just answered instead
      // fails on any write: its body was consumed by the first attempt.
      const token = tokenStore.getAccess();
      request.headers.set("Authorization", `Bearer ${token}`);
      return ky.retry();
    }
    if (result === "invalid") {
      tokenStore.clear();
      // The redirect to login is handled by the route guard when auth state changes.
      window.dispatchEvent(new Event("auth:logout"));
    } else if (result === "network") {
      // The connection dropped between the 401 and the refresh attempt.
      // Don't hand back the 401 — the UI would show a misleading auth error
      // ("Unauthorized") while the session is intentionally being preserved.
      // Throw a status-0 connection error so toApiError/getErrorMessage and
      // any offline classification read it as connectivity loss.
      throw new ApiError(0, t("errors.api.unreachable"));
    } else if (result === "busy") {
      // The session is kept; this one request is refused for now.
      throw new ApiError(TOO_MANY_REQUESTS, t("errors.api.tooManyRequests"));
    }
  }
  return response;
};

/**
 * A call the service refuses until the person has just proved themselves again (a critical act: 403 with a
 * stable code the product names in `setFreshCodeGate`) is asked once more after `ask` answers true: it shows the person a prompt, checks the
 * code they give, and resolves whether the refusal can now be tried again. Several calls refused at once share one
 * prompt, which is the product's to arrange; a call whose prompt is cancelled is handed the refusal as it came.
 */
let freshCodeGate: { code: string; ask: () => Promise<boolean> } | null = null;

/** Name the refusal code that means "prove yourself again" and the prompt that answers it (`null` removes it). */
export function setFreshCodeGate(gate: { code: string; ask: () => Promise<boolean> } | null): void {
  freshCodeGate = gate;
}

const freshCodeOn403: AfterResponseHook = async ({ request, response, retryCount }) => {
  // A request may already have been tried again once for a refreshed token; the second try is this one's.
  if (response.status !== 403 || !freshCodeGate || retryCount >= RETRY_LIMIT) return response;
  const body = (await response
    .clone()
    .json()
    .catch(() => undefined)) as { code?: unknown; error?: { code?: unknown } } | undefined;
  const code = typeof body?.code === "string" ? body.code : body?.error?.code;
  if (code !== freshCodeGate.code) return response;
  if (!(await freshCodeGate.ask())) return response;
  // The prompt may have outlasted the token (a refresh in between): send what is current.
  const token = tokenStore.getAccess();
  if (token) request.headers.set("Authorization", `Bearer ${token}`);
  return ky.retry();
};

/** A plain-text refusal longer than this is a page, not a reason. */
const MAX_TEXT_MESSAGE = 400;

/** Field errors keyed by field, one sentence each: Laravel sends a list of sentences per field. */
function firstMessages(
  errors: Record<string, string | string[]> | undefined,
): Record<string, string> | undefined {
  if (!errors) return undefined;
  const out: Record<string, string> = {};
  for (const [field, value] of Object.entries(errors)) {
    const text = Array.isArray(value) ? value[0] : value;
    if (typeof text === "string" && text) out[field] = serverSentenceText(text);
  }
  return Object.keys(out).length ? out : undefined;
}

const normalizeError: BeforeErrorHook = ({ error }) => {
  // Network/timeout failures never carry a response — leave them untouched so
  // toApiError classifies them as connectivity loss.
  if (!isHTTPError(error)) return error;
  const { response, data } = error;
  let message = t("errors.api.generic");
  let fieldErrors: Record<string, string> | undefined;
  // ky pre-parses the response body onto `error.data` before this hook runs and
  // consumes the stream doing so, so read `data` rather than `response.json()`.
  // JSON content types arrive parsed; anything else arrives as text.
  let body:
    | {
        message?: string;
        /** RFC 9457 Problem Details carry the stable name of the refusal beside the sentence. */
        code?: unknown;
        error?: string | { code?: number | string; message?: string };
        errors?: Record<string, string | string[]>;
        violations?: Violation[];
        // RFC 9457 Problem Details: `detail` is the sentence, `title` the generic label.
        detail?: string;
        title?: string;
      }
    | undefined;
  if (typeof data === "string") {
    try {
      body = JSON.parse(data);
    } catch {
      // Not JSON: the service answers a body it cannot read with the
      // deserializer's sentence as plain text. That sentence is the reason, so
      // it is the message — a generic line in its place hides what to fix.
      const text = data.trim();
      if (text && text.length <= MAX_TEXT_MESSAGE) body = { message: text };
    }
  } else if (data && typeof data === "object") {
    body = data as typeof body;
  }
  // The stable name of a refusal, kept even on a rate limit: a screen words a lock of its own (too many wrong
  // codes) differently from the service being busy.
  // The code may sit at the top (`{ code }`) or under `error` (`{ error: { code } }`, a service's error envelope).
  const stableCode =
    typeof body?.code === "string"
      ? body.code
      : typeof body?.error === "object" && typeof body.error?.code === "string"
        ? body.error.code
        : undefined;
  if (response.status === TOO_MANY_REQUESTS) {
    // A rate limit is said calmly and the same way whatever the service sent
    // (a terse "Too Many Attempts.", or a whole HTML page), and once for the page.
    announceTooManyRequests();
    body = stableCode ? { code: stableCode } : undefined;
    message = t("errors.api.tooManyRequests");
  }
  if (
    response.status === 403 &&
    stableCode !== undefined &&
    stableCode === twoFactorCodesOf(session.twoFactor).enrollmentRequired
  ) {
    announceTwoFactorEnrollment();
  }
  if (body) {
    // The backend uses two envelope shapes: `{ message }` and the nested
    // `{ error: { code, message } }` (e.g. auth + validation failures). Read both
    // so the real server message reaches the user instead of a generic fallback.
    const nested = typeof body.error === "object" ? body.error?.message : body.error;
    if (body.message) message = serverSentenceText(body.message);
    else if (nested) message = nested;
    else if (body.detail) message = body.detail;
    // A title that is only the word "Error" says nothing: the generic sentence reads better than it does.
    else if (body.title && !/^error$/i.test(body.title.trim())) message = body.title;
    // A write the service refused for named rules lists them: each marks its field, and
    // the message says them all, without the layer names in front of the first one.
    // A rule a product worded by its code is said in those words.
    if (body.violations?.length)
      message = body.violations
        .map((v) => serverRuleText(v.code, v.params) ?? v.message)
        .join("; ");
    // A refusal that lists a sentence per field beside its violations keeps the sentence, except where the
    // violation's code has words of its own.
    const stated = firstMessages(body.errors);
    fieldErrors =
      (stated ? { ...stated, ...codedFieldErrors(body.violations) } : undefined) ??
      fieldErrorsFromViolations(body.violations) ??
      fieldErrorsFromMessage(message);
  }
  // Wrap as ApiError via a property (ky requires returning an HTTPError).
  const nestedCode = typeof body?.error === "object" ? body.error?.code : undefined;
  const code =
    typeof body?.code === "string"
      ? body.code
      : typeof nestedCode === "string"
        ? nestedCode
        : undefined;
  // A refusal a product worded by its code is said in those words, whatever the service's sentence was.
  message = refusalText(code) ?? message;
  (error as HTTPError & { apiError?: ApiError }).apiError = new ApiError(
    response.status,
    message,
    fieldErrors,
    code,
  );
  return error;
};

/**
 * Retries happen only when a hook asks for one, never on their own.
 *
 * A limit above zero is what makes ky keep an unread copy of each request, which is
 * the only way a write can be sent a second time after a refreshed token. With
 * no method and no status listed, nothing ky would retry by itself qualifies,
 * so a failure still surfaces at once; `ky.retry()` from `refreshOn401` is the
 * forced retry for an expired token, and `freshCodeOn403` the one for a refusal
 * that asks for a new code. A write refused for its token and then for a code
 * is the reason for two: each hook retries only its own case.
 */
const RETRY_LIMIT = 2;
const retryOnlyOnRequest = { limit: RETRY_LIMIT, methods: [], statusCodes: [], delay: () => 0 };

const authHooks = {
  beforeRequest: [injectAuth, injectTenant, injectLanguage],
  afterResponse: [refreshOn401, freshCodeOn403],
  beforeError: [normalizeError],
};

// Credentials follow the backend (`wire.credentials`). A cookie session needs `include`: a
// cross-origin response may only set a cookie when the request carried credentials, so without
// it a sign-in succeeds and the refresh cookie is silently dropped. The cookie's Path keeps it
// off every route but /api/v1/auth, so data calls send nothing extra. A bearer token needs none.
export const api = ky.create({
  prefix: API_BASE_URL,
  credentials: wire.credentials,
  timeout: 20_000,
  retry: retryOnlyOnRequest,
  hooks: authHooks,
});

const rawGeneratedHttp = ky.create({
  credentials: wire.credentials,
  timeout: 20_000,
  retry: retryOnlyOnRequest,
  hooks: authHooks,
});

/**
 * Transport for GENERATED code (`@/generated/.../infrastructure`).
 * No `prefix` because the generated api client already builds absolute URLs,
 * but it still uses the same auth hooks (JWT + refresh + Sentry-friendly errors).
 * Injected into the generator via `setHttpRequest` in main.tsx.
 *
 * Each request and response passes through the backend's wire adapter
 * (`@/lib/api/adapters`), which is where backends differ: the Backbone one bridges casing
 * (snake_case webapp, camelCase API), the salt one translates paths, queries and envelopes.
 */
export const generatedHttp = async (
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const req = wire.request({ url, init: init ?? {} });
  // ky throws on non-2xx (handled by the error hooks); only successful responses reach here.
  const res = await rawGeneratedHttp(req.url, req.init);
  return wire.response(res, req);
};

/**
 * Whether a thrown value means the server was never reached: the connection
 * dropped, the request timed out or was aborted. ky wraps a failed fetch in
 * NetworkError only when it recognises the runtime's wording, so a bare fetch
 * TypeError is matched by its message too — never every TypeError, since a
 * fault in the page's own code is one as well.
 */
export function isConnectionFailure(err: unknown): boolean {
  if (isNetworkError(err) || isTimeoutError(err)) return true;
  // An abort arrives as a DOMException, which is not an Error in every runtime.
  const name = (err as { name?: unknown } | null)?.name;
  if (name === "AbortError" || name === "TimeoutError") return true;
  return err instanceof TypeError && /fetch|network|load failed|request failed/i.test(err.message);
}

/**
 * The status an error with no HTTP reply of its own is given: a 2xx the client
 * could not use, or a fault in the page. It is not status 0, which the screens
 * read as "offline", and it reads as transient where a session is concerned —
 * a reply the page could not handle is no reason to sign anyone out.
 */
const UNEXPECTED_STATUS = 500;

/** Unwrap a ky error into a consistent ApiError for the UI. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof HTTPError) {
    const wrapped = (err as HTTPError & { apiError?: ApiError }).apiError;
    if (wrapped) return wrapped;
    return new ApiError(err.response.status, err.message);
  }
  if (isConnectionFailure(err)) return new ApiError(0, t("errors.api.unreachable"));
  // The generated clients' own error: the service answered, and either refused
  // (its status) or replied `success: false` inside a 2xx (a 500 it assigns).
  if (err instanceof CrudApiError) return new ApiError(err.status, err.message);
  const detail = getErrorMessage(err, "");
  return new ApiError(
    UNEXPECTED_STATUS,
    detail ? t("errors.api.unexpectedDetail", { detail }) : t("errors.api.unexpected"),
  );
}

/**
 * Best-effort human message from any thrown value. Order matters: a ky
 * `HTTPError` carries the detailed, backend-parsed message under `.apiError`
 * (set by `normalizeError`) while its own `.message` is generic — so unwrap
 * that first. Also covers our `ApiError`, the generated `CrudApiError`, plain
 * Errors, strings, and raw `{ message } | { error }` envelopes. Used to surface
 * backend failures (e.g. a 400 "Result set too deep…") to the user.
 */
export function getErrorMessage(error: unknown, fallback = t("errors.api.unexpected")): string {
  if (!error) return fallback;
  if (typeof error === "string") return error;
  // ky's own words for it are English and carry the address.
  if (isConnectionFailure(error)) return t("errors.api.unreachable");
  if (typeof error === "object") {
    const e = error as Record<string, unknown>;
    const wrapped = e.apiError as { message?: string } | undefined;
    if (wrapped?.message) return wrapped.message;
    if (typeof e.message === "string" && e.message) return e.message;
    if (typeof e.error === "string" && e.error) return e.error;
    // Nested envelope: { error: { message } }
    const nested = e.error as { message?: unknown } | undefined;
    if (
      nested &&
      typeof nested === "object" &&
      typeof nested.message === "string" &&
      nested.message
    ) {
      return nested.message;
    }
  }
  return fallback;
}
