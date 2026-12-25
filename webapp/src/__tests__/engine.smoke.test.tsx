import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { configure, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { queryClient } from "@/lib/query/queryClient";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

// Each test here walks a whole screen through many renders, one wait after another. Beside the rest of the
// suite on a busy machine it can pass the defaults (a second for each wait, five for the test) and fail at
// whichever step happened to be slow. The limits are raised for this file only; a test that is really stuck
// still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * The whole chain once, on a fixture entity: a generated-shaped entity is built into a
 * descriptor, registered, given a place in the menu, and rendered through the router as a list
 * and as a record. It proves the pieces fit (menu → router → page → engine → repository), which
 * the unit tests of each piece cannot. The entity stands in for generated output, so the
 * skeleton, which generates none, can still check it.
 */
const widgetSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  price: z.number(),
  is_active: z.boolean().optional(),
});
const rows = [
  { id: "w-1", name: "Anvil", price: 120, is_active: true },
  { id: "w-2", name: "Bellows", price: 80, is_active: false },
];
const page = {
  data: rows,
  total: rows.length,
  page: 1,
  limit: 25,
  totalPages: 1,
  hasNext: false,
  hasPrev: false,
};
const repository = {
  findAll: vi.fn().mockResolvedValue(page),
  findById: vi.fn().mockImplementation(async (id: string) => rows.find((r) => r.id === id)),
  count: vi.fn().mockResolvedValue(rows.length),
};

beforeAll(() => {
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;

  const built = buildResources({
    schemas: {
      "/src/generated/shop/domain/entity/Widget.schema.ts": {
        widgetSchema,
        createWidgetSchema: widgetSchema.omit({ id: true }),
        updateWidgetSchema: widgetSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/shop/infrastructure/repository/WidgetRepositoryImpl.ts": {
        getWidgetRepository: () => repository,
      },
    },
    apiClients: {},
    allSchemaPaths: ["/src/generated/shop/domain/entity/Widget.schema.ts"],
    configs: new Map(),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        sections: [{ label: "Catalog", items: [{ key: "widget", label: "Widgets" }] }],
      },
    ],
  });
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderAt(path: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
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
  return router;
}

describe("a registered entity, through the router", () => {
  it("builds a descriptor named for the entity", async () => {
    const { getResource } = await import("@/crud/registry");
    expect(getResource("widget")?.label.plural).toBe("Widgets");
  });

  it("renders its list with the rows the repository returned", async () => {
    await renderAt(paths.list("shop", "widget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    expect(screen.getAllByText("Bellows").length).toBeGreaterThan(0);
    expect(repository.findAll).toHaveBeenCalled();
  });

  it("lists the app and the screen in the sidebar", async () => {
    await renderAt(paths.app("shop"));
    await waitFor(() => expect(screen.getAllByText("Widgets").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
  });

  it("renders a record from its own URL", async () => {
    await renderAt(paths.record("shop", "widget", "w-1"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    expect(repository.findById).toHaveBeenCalledWith("w-1");
  });
});
