import { MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterContext } from "@/router";

/** The session as the provider reports it; each case moves it on and re-renders. */
const session = vi.hoisted(() => ({
  status: "loading" as "loading" | "authenticated" | "unauthenticated",
}));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ status: session.status, can: () => true, runs: () => true }),
}));

import { AppRouter } from "./AppRouter";

afterEach(() => {
  cleanup();
  session.status = "loading";
});

/**
 * A router as small as the app's: sign-in, and a guarded screen whose guard sends anyone not signed in to sign-in,
 * as the app's did before it knew about a restore. Every address the router goes to is recorded.
 */
function tinyRouter(visited: string[]) {
  return (context: RouterContext) => {
    const root = createRootRouteWithContext<RouterContext>()({ component: () => <Outlet /> });
    const login = createRoute({
      getParentRoute: () => root,
      path: "/login",
      component: () => <p>Sign-in page</p>,
    });
    const page = createRoute({
      getParentRoute: () => root,
      path: "/orders",
      beforeLoad: ({ context: c }) => {
        // A guard run while the session is still being restored is the bug itself.
        if (session.status === "loading") visited.push("guard ran while restoring");
        if (!c.auth.isAuthenticated()) throw redirect({ to: "/login" });
      },
      component: () => <p>Orders page</p>,
    });
    const history = createMemoryHistory({ initialEntries: ["/orders"] });
    history.subscribe(() => visited.push(history.location.pathname));
    const router = createRouter({ routeTree: root.addChildren([login, page]), context, history });
    // Re-running the guards while the session is still being restored is what sent a reload to /login: in the
    // browser the router runs them at once, and they find no session yet.
    const invalidate = router.invalidate.bind(router);
    router.invalidate = ((...args: Parameters<typeof invalidate>) => {
      if (session.status === "loading") visited.push("guards re-run while restoring");
      return invalidate(...args);
    }) as typeof router.invalidate;
    // biome-ignore lint/suspicious/noExplicitAny: a test's own route tree, not the app's registered one
    return router as any;
  };
}

const draw = (visited: string[]) =>
  render(
    <MantineProvider>
      <AppRouter build={tinyRouter(visited)} />
    </MantineProvider>,
  );

describe("a reload with a stored session", () => {
  it("shows the loading state while the session is restored, then the screen, never sign-in", async () => {
    const visited: string[] = [];
    const view = draw(visited);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("Sign-in page")).toBeNull();

    // The restore answers: the person is signed in.
    session.status = "authenticated";
    await act(async () => {
      view.rerender(
        <MantineProvider>
          <AppRouter build={tinyRouter(visited)} />
        </MantineProvider>,
      );
    });

    expect(await screen.findByText("Orders page")).toBeTruthy();
    expect(screen.queryByText("Sign-in page")).toBeNull();
    expect(visited).not.toContain("/login");
    expect(visited).not.toContain("guard ran while restoring");
    expect(visited).not.toContain("guards re-run while restoring");
  });

  it("goes to sign-in only once the restore has found no session", async () => {
    const visited: string[] = [];
    const view = draw(visited);
    expect(visited).not.toContain("/login");

    session.status = "unauthenticated";
    await act(async () => {
      view.rerender(
        <MantineProvider>
          <AppRouter build={tinyRouter(visited)} />
        </MantineProvider>,
      );
    });

    expect(await screen.findByText("Sign-in page")).toBeTruthy();
  });
});
