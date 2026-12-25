import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { usePanel } from "@/shell/panel";

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

// Someone who may read the gadgets but not change them.
vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((permission) => permission !== "gadget.update"),
);

/**
 * A resource with a screen of its own for creating and editing one record (`editor`): a gadget too rich for
 * the generic form, changed only through its verbs. Its list opens that screen from a row, keeps the side
 * panel behind a small "quick look" button, offers "New gadget" although it takes no generic writes, and its
 * record page sends the reader on to the screen.
 */
const gadgetSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["draft", "live"]),
});
const gadgetRows = [
  { id: "g-1", name: "Gizmo", status: "live" },
  { id: "g-2", name: "Doohickey", status: "draft" },
];
const gadgetRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

// The same kind of record without a screen of its own: rows still open in the side panel.
const plainSchema = z.object({ id: z.string(), name: z.string() });
const plainRepository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

const pageOf = (data: unknown[]) => ({
  data,
  total: data.length,
  page: 1,
  limit: 25,
  totalPages: 1,
  hasNext: false,
  hasPrev: false,
});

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
      "/src/generated/shop/domain/entity/Gadget.schema.ts": {
        gadgetSchema,
        createGadgetSchema: gadgetSchema.omit({ id: true }),
        updateGadgetSchema: gadgetSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Plain.schema.ts": {
        plainSchema,
        createPlainSchema: plainSchema.omit({ id: true }),
        updatePlainSchema: plainSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/shop/infrastructure/repository/GadgetRepositoryImpl.ts": {
        getGadgetRepository: () => gadgetRepository,
      },
      "/src/generated/shop/infrastructure/repository/PlainRepositoryImpl.ts": {
        getPlainRepository: () => plainRepository,
      },
    },
    apiClients: {},
    allSchemaPaths: [
      "/src/generated/shop/domain/entity/Gadget.schema.ts",
      "/src/generated/shop/domain/entity/Plain.schema.ts",
    ],
    configs: new Map([
      [
        "gadget",
        {
          writes: "verbs-only",
          permissions: { read: "gadget.read", update: "gadget.update" },
          editor: {
            create: "/shop/gadget/new",
            edit: (id: string) => `/shop/gadget/${id}/edit`,
          },
        },
      ],
    ]),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        sections: [
          {
            label: "Catalog",
            items: [
              { key: "gadget", label: "Gadgets" },
              { key: "plain", label: "Plains" },
            ],
          },
        ],
      },
    ],
  });
});

beforeEach(() => {
  gadgetRepository.findAll.mockReset().mockResolvedValue(pageOf(gadgetRows));
  gadgetRepository.findById.mockReset().mockResolvedValue(gadgetRows[0]);
  gadgetRepository.count.mockReset().mockResolvedValue(gadgetRows.length);
  plainRepository.findAll.mockReset().mockResolvedValue(pageOf([{ id: "p-1", name: "Plainly" }]));
  plainRepository.count.mockReset().mockResolvedValue(1);
});

/** Answers the panel's `(min-width: 48em)` query for a window `width` px wide, as a browser would. */
const nativeMatchMedia = window.matchMedia;
function setWindowWidth(width: number) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("min-width: 48em") ? width >= 768 : false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
beforeEach(() => setWindowWidth(1280));

const original = usePanel.getState().open;
afterEach(() => {
  cleanup();
  usePanel.setState({ open: original });
  window.matchMedia = nativeMatchMedia;
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderAt(path: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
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
  return router;
}

const _shown = (text: string) =>
  waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0), { timeout: 5000 });

describe("a reader of a resource with an edit screen of its own", () => {
  it("keeps the record page instead of being sent to the edit screen", async () => {
    const router = await renderAt(paths.record("shop", "gadget", "g-2"));
    await new Promise((r) => setTimeout(r, 50));
    expect(router.state.location.pathname).toBe(paths.record("shop", "gadget", "g-2"));
  });
});
