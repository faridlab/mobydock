/**
 * App-level configuration sourced from Vite env vars.
 *
 * Set these per project in `.env` (see `.env.example`). `APP_NAME` drives the
 * sidebar/login wordmark and is the one branding knob most projects override.
 */

export const APP_NAME: string = import.meta.env.VITE_APP_NAME ?? "Backbone Admin";

/** BCP-47 locale used for number/date formatting (see src/lib/format.ts). */
export const LOCALE: string = import.meta.env.VITE_LOCALE || "en-US";

/** ISO-4217 currency code used by the currency formatter. */
export const CURRENCY: string = import.meta.env.VITE_CURRENCY || "USD";

/**
 * Run without a backend: skip the login flow and start with a stub session.
 *
 * For frontend work before the API exists. Enable with `VITE_AUTH_BYPASS=true`
 * in a local `.env`; absent or any other value leaves real auth untouched.
 *
 * Deliberately gated on `import.meta.env.DEV`, which is false in `vite build`.
 * A production bundle therefore CANNOT bypass auth even if the variable leaks
 * into its environment — the check is compiled out rather than merely unset.
 * That also means `pnpm preview` of a build has real auth; only `pnpm dev`
 * (and the test runner) honour the flag.
 */
export const AUTH_BYPASS: boolean =
  import.meta.env.DEV && import.meta.env.VITE_AUTH_BYPASS === "true";

/**
 * Show features that are still being built, such as saved list views that live in one
 * screen's state and are not stored yet.
 *
 * On by default in `pnpm dev`, off in a build, so a real user never meets a control whose
 * result is not kept. Set `VITE_SHOW_DRAFTS=false` in dev to see what users get, or `true`
 * on a demo build to show them.
 */
export const SHOW_DRAFTS: boolean =
  import.meta.env.VITE_SHOW_DRAFTS === undefined || import.meta.env.VITE_SHOW_DRAFTS === ""
    ? import.meta.env.DEV
    : import.meta.env.VITE_SHOW_DRAFTS === "true";
