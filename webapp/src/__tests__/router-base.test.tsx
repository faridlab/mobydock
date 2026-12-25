import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { buildRouter, routerBasepath } from "@/router";

const ctx = { auth: { isAuthenticated: () => false, can: () => false } };

async function loadAt(path: string, basepath: string) {
  const router = buildRouter(ctx, basepath);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  return router;
}

const isNotFound = (router: Awaited<ReturnType<typeof loadAt>>) =>
  router.state.matches.some((m) => m._notFound || m.status === "notFound");

describe("router base path", () => {
  it("is the root for a root base, the prefix for a sub-path, and the root for a relative base", () => {
    expect(routerBasepath("/")).toBe("/");
    expect(routerBasepath("/admin/")).toBe("/admin");
    expect(routerBasepath("/admin")).toBe("/admin");
    expect(routerBasepath("/a/b//")).toBe("/a/b");
    expect(routerBasepath("./")).toBe("/");
    expect(routerBasepath("")).toBe("/");
  });

  it("routes a URL under the prefix when the app is served at /admin/", async () => {
    const inside = await loadAt("/admin/login", "/admin");
    expect(isNotFound(inside)).toBe(false);
    expect(inside.state.matches.some((m) => m.routeId === "/login")).toBe(true);
  });

  it("builds links with the prefix", async () => {
    const router = await loadAt("/admin/login", "/admin");
    expect(router.buildLocation({ to: "/login" }).href).toBe("/admin/login");
  });
});
