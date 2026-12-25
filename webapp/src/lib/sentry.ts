import * as Sentry from "@sentry/react";

/**
 * Initialize error tracking (Tier 3).
 * Safe to call in dev — if the DSN is empty, it does nothing.
 */
export function initSentry() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: import.meta.env.VITE_APP_ENV ?? "development",
    tracesSampleRate: 0.1,
  });
}
