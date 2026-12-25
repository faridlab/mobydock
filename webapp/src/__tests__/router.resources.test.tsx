import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";
import { buildRouter } from "@/router";

/** The registry's fetch, held open until a case lets it through. */
const registry = vi.hoisted(() => ({
  release: () => {},
  gate: Promise.resolve() as Promise<unknown>,
  asked: 0,
  setupAsked: 0,
}));
vi.mock("@/crud/loadResources", () => ({
  loadResources: () => {
    registry.asked += 1;
    return registry.gate;
  },
  loadShellSetup: () => {
    registry.setupAsked += 1;
    return registry.gate;
  },
  warmResources: () => {},
}));

function holdRegistry() {
  registry.asked = 0;
  registry.setupAsked = 0;
  registry.gate = new Promise((resolve) => {
    registry.release = () => resolve(undefined);
  });
}

function routerAt(path: string, authenticated: boolean) {
  const ctx = { auth: { isAuthenticated: () => authenticated, can: () => true } };
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  return router;
}

/**
 * The registry of resources is not in the first load: the signed-in shell's guard fetches it, so the screens under
 * the shell are matched only once every descriptor is registered, and the pages before sign-in never wait for it.
 */
describe("the registry on demand", () => {
  it("holds the signed-in shell until the registry has arrived", async () => {
    holdRegistry();
    const router = routerAt("/", true);
    let loaded = false;
    const loading = router.load().then(() => {
      loaded = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(registry.asked).toBe(1);
    expect(loaded).toBe(false);
    registry.release();
    await loading;
    expect(loaded).toBe(true);
    expect(router.state.location.pathname).toBe("/");
  });

  it("does not fetch it for the sign-in page, or for a visitor sent there", async () => {
    holdRegistry();
    const signIn = routerAt("/login", false);
    await signIn.load();
    expect(signIn.state.location.pathname).toBe("/login");
    const sentThere = routerAt("/", false);
    await sentThere.load();
    expect(sentThere.state.location.pathname).toBe("/login");
    expect(registry.asked).toBe(0);
  });

  it("holds the invitation page for the shell setup alone, not for the registry", async () => {
    holdRegistry();
    const router = routerAt("/accept-invite", false);
    let loaded = false;
    const loading = router.load().then(() => {
      loaded = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(registry.setupAsked).toBe(1);
    expect(registry.asked).toBe(0);
    expect(loaded).toBe(false);
    registry.release();
    await loading;
    expect(loaded).toBe(true);
    expect(router.state.location.pathname).toBe("/accept-invite");
  });
});
