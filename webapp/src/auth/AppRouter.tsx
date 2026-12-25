import { RouterProvider } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { ShellPending } from "@/components/page/ShellPending";
import { buildRouter, type RouterContext } from "@/router";
import { focusAccountPath, focusFor } from "@/shell/focus";

/**
 * The router, kept in step with the session.
 *
 * The router needs the auth status in its context (for guards). Since auth lives in a React context, the router is
 * built ONCE and its guards re-run whenever the status changes; they read the latest status through a ref.
 *
 * While the stored session is being restored (a reload: the refresh, then the profile), nothing is routed: the
 * guards are not run and the screen shows the loading state. Running them then would find "no session yet" and send
 * the address to /login for a moment before the restore came back with the person, which is what every reload
 * used to show. Only a restore that found no session sends anyone to /login.
 */
export function AppRouter({ build = buildRouter }: { build?: typeof buildRouter } = {}) {
  const auth = useAuth();
  const { status } = auth;

  // Always point at the latest auth via a ref. Route guards (beforeLoad) read this ref, so navigate() right after
  // login doesn't see a stale context (which previously triggered a redirect loop / freeze).
  const authRef = useRef(auth);
  authRef.current = auth;

  const authContext: RouterContext["auth"] = {
    isAuthenticated: () => authRef.current.status === "authenticated",
    restoring: () => authRef.current.status === "loading",
    can: (p) => authRef.current.can(p),
    runs: (m) => authRef.current.runs(m),
    focus: () => focusFor(authRef.current.user?.roles)?.path ?? null,
    focusAccount: () => focusAccountPath(authRef.current.user?.roles),
  };

  // Build the router only once (lazy init), not on every render.
  const [router] = useState(() => build({ auth: authContext }));

  // When the status is known, and whenever it changes after that, re-run the guards. Not while restoring: a guard
  // run then would redirect on a session that is only not known yet.
  useEffect(() => {
    if (status === "loading") return;
    router.invalidate();
  }, [status, router]);

  if (status === "loading") return <SessionRestoring />;

  return <RouterProvider router={router} context={{ auth: authContext }} />;
}

/** What a reload shows while the stored session is restored: a calm loader, never the sign-in page. */
function SessionRestoring() {
  return <ShellPending data-session-restoring />;
}
