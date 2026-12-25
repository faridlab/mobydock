import { describe, expect, it } from "vitest";
import { buildRouter } from "@/router";

const ctx = { auth: { isAuthenticated: () => false, can: () => false } };

/**
 * The sign-in pages are fetched when their address opens, not shipped in the first load: each public route's
 * component is a lazy one (it carries `preload`, which a plain component does not).
 */
describe("the sign-in routes", () => {
  it("each load their page on demand", () => {
    const router = buildRouter(ctx, "/");
    const routes = router.routesByPath as unknown as Record<
      string,
      { options: { component?: { preload?: unknown } } }
    >;
    for (const path of [
      "/login",
      "/forgot-password",
      "/reset-password",
      "/register",
      "/verify-email",
      "/accept-invite",
    ]) {
      const component = routes[path]?.options.component;
      expect(component, path).toBeDefined();
      expect(typeof component?.preload, `${path} is a lazy route component`).toBe("function");
    }
  });
});
