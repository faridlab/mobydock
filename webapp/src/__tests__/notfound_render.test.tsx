import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { AuthProvider } from "@/auth/AuthProvider";
import { queryClient } from "@/lib/query/queryClient";
import "@/resources";
import { allResources } from "@/crud/registry";
import { appOfKey } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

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

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function loadAt(path: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  return router;
}

async function renderAt(path: string) {
  const router = await loadAt(path);
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MantineProvider>
          <RouterProvider router={router} />
        </MantineProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

/** Did the match chain end in a not-found? (`router.state.statusCode` no longer exists.) */
const isNotFound = (router: Awaited<ReturnType<typeof loadAt>>) =>
  router.state.matches.some((m) => m._notFound || m.status === "notFound");

describe("routing", () => {
  it("shows the NotFoundPage for an unknown path", async () => {
    await renderAt("/does-not-exist");
    await waitFor(() => expect(screen.getByText(/Nothing to see here/i)).toBeTruthy());
    expect(screen.getByText(/Back to home/i)).toBeTruthy();
  });

  it("says a module is not switched on, in place of 'not found', for a resource of a module the store does not run", async () => {
    const first = allResources().find((r) => r.module);
    const app = first ? appOfKey(first.name) : undefined;
    if (!first || !app) return; // empty skeleton: no resource names a module
    const off = { auth: { ...ctx.auth, runs: (m?: string) => !m || m !== first.module } };
    const router = buildRouter(off);
    router.update({
      context: off,
      history: createMemoryHistory({ initialEntries: [paths.list(app.id, first.name)] }),
    });
    await router.load();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <MantineProvider>
            <RouterProvider router={router} />
          </MantineProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText(/is not switched on here/i)).toBeTruthy());
    expect(screen.queryByText(/Nothing to see here/i)).toBeNull();
  });

  it("rejects a first segment that names no app", async () => {
    // `/$appId` matches ANY single segment; the route guard is what turns an unknown one
    // into a 404 instead of an empty app overview.
    expect(isNotFound(await loadAt("/does-not-exist"))).toBe(true);
  });

  it("rejects a resource the named app does not list", async () => {
    expect(isNotFound(await loadAt("/does-not-exist/also-missing"))).toBe(true);
  });

  // Skips when the skeleton has no generated entities yet (run `pnpm schema:gen`
  // to populate src/generated, then resources register and this asserts routing).
  it("routes a resource under its app, not at the root", async () => {
    const first = allResources()[0];
    const app = first ? appOfKey(first.name) : undefined;
    if (!first || !app) return; // empty skeleton — nothing to route to
    const path = paths.list(app.id, first.name);
    const router = await loadAt(path);
    expect(isNotFound(router)).toBe(false);
    expect(router.state.location.pathname).toBe(path);
  });
});
