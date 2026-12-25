import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The guard, end to end.
 *
 * Nothing below the root renders signed out, signing in returns you to where you were headed, and the
 * screens that must stay reachable without a session still are. Most of the API refuses to answer without
 * a session, so a screen that rendered before the check would show a wall of failed reads instead of the
 * sign-in page.
 *
 * `AUTH_BYPASS` is read at module load, so each case resets the module registry and re-imports the router
 * with the environment already stubbed. That re-imports the whole app graph, so these need a larger budget
 * than the 5s default.
 */
const TIMEOUT = 30_000;

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Load the router fresh under the current env, then resolve `path`. */
async function loadAt(path: string, authenticated: boolean, restoring = false) {
  vi.resetModules();
  const { buildRouter } = await import("@/router");
  const ctx = {
    auth: { isAuthenticated: () => authenticated, restoring: () => restoring, can: () => true },
  };
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  return router;
}

describe("the auth guard", () => {
  it(
    "opens the home page at the root for a signed-in visitor",
    async () => {
      const router = await loadAt("/", true);
      expect(router.state.location.pathname).toBe("/");
    },
    TIMEOUT,
  );

  it(
    "never sends a session that is still being restored to sign-in",
    async () => {
      const router = await loadAt("/shop/widget/w-1", false, true);
      expect(router.state.location.pathname).toBe("/shop/widget/w-1");
    },
    TIMEOUT,
  );

  it(
    "bounces a signed-out visitor to sign-in",
    async () => {
      const router = await loadAt("/", false);
      expect(router.state.location.pathname).toBe("/login");
    },
    TIMEOUT,
  );

  it(
    "guards a deep resource link and remembers where it was going",
    async () => {
      // The whole point of capturing `redirect`: signing in has to return the visitor to the record they
      // followed a link to, not to the home page.
      const router = await loadAt("/shop/widget/w-1", false);
      expect(router.state.location.pathname).toBe("/login");
      expect(String(router.state.location.search.redirect)).toContain("/shop/widget/w-1");
    },
    TIMEOUT,
  );

  it(
    "leaves sign-in reachable without a session",
    async () => {
      const router = await loadAt("/login", false);
      expect(router.state.location.pathname).toBe("/login");
    },
    TIMEOUT,
  );

  it(
    "leaves the account flows reachable without a session",
    async () => {
      for (const path of ["/register", "/forgot-password", "/verify-email"]) {
        const router = await loadAt(path, false);
        expect(router.state.location.pathname, path).toBe(path);
      }
    },
    TIMEOUT,
  );
});

describe("AUTH_BYPASS", () => {
  it(
    "does not steer routing: it only supplies the stub session",
    async () => {
      // The guard still decides, and it still reads the context the provider gives it.
      vi.stubEnv("VITE_AUTH_BYPASS", "true");
      expect((await loadAt("/", true)).state.location.pathname).toBe("/");
      expect((await loadAt("/", false)).state.location.pathname).toBe("/login");
    },
    TIMEOUT,
  );
});
