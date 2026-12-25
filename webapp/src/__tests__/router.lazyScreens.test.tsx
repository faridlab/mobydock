import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RoutePending } from "@/components/page/RoutePending";
import { buildRouter } from "@/router";

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

/**
 * The engine's own screens are fetched when their address opens, not shipped in the first load: each route's
 * component is a lazy one (it carries `preload`, which a plain component does not), and the router shows the shape
 * of a page while one is still arriving.
 */
describe("the engine's screens", () => {
  it("each load on demand", () => {
    const router = buildRouter(ctx, "/");
    const routes = router.routesByPath as unknown as Record<
      string,
      { options: { component?: { preload?: unknown } } }
    >;
    for (const path of [
      "/$appId/$resourceId",
      "/$appId/$resourceId/new",
      "/$appId/$resourceId/report",
      "/$appId/$resourceId/$recordId",
    ]) {
      const component = routes[path]?.options.component;
      expect(component, path).toBeDefined();
      expect(typeof component?.preload, `${path} is a lazy route component`).toBe("function");
    }
  });

  it("shows the shape of a page while one is being fetched, after a short wait", () => {
    const router = buildRouter(ctx, "/");
    expect(router.options.defaultPendingComponent).toBe(RoutePending);
    expect(router.options.defaultPendingMs).toBeLessThanOrEqual(250);
    expect(router.options.defaultPendingMinMs).toBe(0);
  });

  it("draws the placeholder as a busy status", () => {
    render(
      <MantineProvider>
        <RoutePending />
      </MantineProvider>,
    );
    expect(screen.getByRole("status", { busy: true })).toBeTruthy();
  });
});
