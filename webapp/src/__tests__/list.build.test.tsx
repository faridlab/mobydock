import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

/**
 * What a build shows: the views still drawn from the design's stamps rather than real dates are not
 * offered. `pnpm dev` and the rest of the suite run with drafts shown (`SHOW_DRAFTS` follows
 * `import.meta.env.DEV`), so this file switches them off the way `vite build` does. The same list in the
 * other file offers Calendar and Timeline, which is what makes this one a real check and not a list that
 * never had them.
 */
vi.mock("@/lib/config", async (original) => ({
  ...(await original<typeof import("@/lib/config")>()),
  SHOW_DRAFTS: false,
}));

const widgetSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["active", "inactive"]),
});
const rows = [{ id: "w-1", name: "Anvil", status: "active" }];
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
  findById: vi.fn().mockResolvedValue(undefined),
  count: vi.fn().mockResolvedValue(rows.length),
};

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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.scrollTo = () => {};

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
    // Every view asked for, so what the build leaves out is the build's doing.
    configs: new Map([["widget", { views: ["table", "board", "calendar", "timeline"] }]]),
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

afterEach(() => cleanup());

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderList() {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.list("shop", "widget")] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ModalsProvider>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("a build hides the draft views", () => {
  it("offers a list as a table and a board, not the calendar and timeline", async () => {
    await renderList();
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    expect(screen.getAllByText("Table").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Board").length).toBeGreaterThan(0);
    expect(screen.queryByText("Calendar")).toBeNull();
    expect(screen.queryByText("Timeline")).toBeNull();
  });
});
