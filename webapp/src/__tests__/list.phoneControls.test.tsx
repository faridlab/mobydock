import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { setCallerGrants } from "@/auth/callerGrants";
import { buildResources } from "@/crud/buildResources";
import { setListEditing } from "@/crud/editability";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { gadgetFields, generatedSources } from "@/test/fixtures";

/** The gadget with a yes/no field, switched in its list cell. */
const flagged = gadgetFields.extend({ featured: z.boolean() });

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * The list on a phone: a column the resource names a control (`columns: [{ field, control: true }]`) stays on
 * every row's card, on a line of its own, although the card shows only the two values that matter most.
 */
const held = vi.hoisted(() => ({ set: new Set<string>() }));
vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((p) => held.set.has(p)),
);

const rows = [
  {
    id: "g-1",
    name: "Anvil",
    sku: "AN-1",
    price_amount: 100,
    stock: 3,
    status: "active",
    maker: "A",
    featured: true,
  },
  {
    id: "g-2",
    name: "Bellows",
    sku: "BE-2",
    price_amount: 50,
    stock: 9,
    status: "paused",
    maker: "B",
    featured: false,
  },
];
const repo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn() };
const service = { aggregate: vi.fn(), bulkDelete: vi.fn(), bulkUpdate: vi.fn() };

const ALL = [
  "gadget:read",
  "gadget:create",
  "gadget:update",
  "gadget:delete",
  "gadget:restore",
  "gadget:purge",
];

function register(
  control: boolean,
  edits?: false,
  cellFields?: readonly string[],
  phone?: boolean,
) {
  registerResources(
    buildResources(
      generatedSources(
        [
          {
            module: "fixture_shop",
            entity: "Gadget",
            schema: flagged,
            repository: repo,
            service,
          },
        ],
        new Map<string, Record<string, unknown>>([
          [
            "gadget",
            {
              listSchema: flagged.pick({
                name: true,
                sku: true,
                price_amount: true,
                stock: true,
                maker: true,
                featured: true,
              }),
              columns: [{ field: "maker", header: "Maker", control, ...(phone ? { phone } : {}) }],
              ...(edits === false ? { edits } : {}),
              ...(cellFields ? { cellFields } : {}),
            },
          ],
        ]),
      ),
    ).resources,
  );
}

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      // A phone: the list draws its rows as cards.
      matches: q.includes("max-width"),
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
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        sections: [{ label: "Shop", items: [{ key: "gadget", label: "Gadgets" }] }],
      },
    ],
  });
});

const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 375, height: 20, top: 0, left: 0, right: 375, bottom: 20, x: 0, y: 0 }) as DOMRect;
  repo.findAll.mockReset().mockResolvedValue({
    data: rows,
    total: 2,
    page: 1,
    limit: 25,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  repo.findById.mockReset().mockResolvedValue(rows[0]);
  repo.count.mockReset().mockResolvedValue(2);
  service.aggregate.mockReset().mockResolvedValue({ groups: [], total: { key: null, count: 2 } });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.getBoundingClientRect = realRect;
  held.set = new Set();
  setCallerGrants(null);
});

async function renderAt(path: string) {
  held.set = new Set(ALL);
  setCallerGrants({ roles: ["staff"], permissions: held.set });
  const ctx = { auth: { isAuthenticated: () => true, can: (p: string) => held.set.has(p) } };
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ModalsProvider>
          <RouterProvider router={router} />
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  return router;
}

describe("a list's cards on a phone", () => {
  it("keep a column the resource names a control on every card, with its header", async () => {
    register(true);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(document.querySelector("[data-phone-row]"), "not drawn as cards").toBeTruthy();
    const controls = Array.from(document.querySelectorAll('[data-phone-control="maker"]'));
    expect(controls.map((c) => c.textContent)).toEqual(["MakerA", "MakerB"]);
  });

  it("leave it to the values without the option", async () => {
    register(false);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(document.querySelector("[data-phone-row]"), "not drawn as cards").toBeTruthy();
    expect(document.querySelector('[data-phone-control="maker"]')).toBeNull();
  });

  it("keep a value the resource names for phone rows among the values, past the two that matter most", async () => {
    register(false);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    const metaText = () =>
      Array.from(document.querySelectorAll("[data-phone-meta]")).map((m) => m.textContent ?? "");
    expect(metaText().some((t) => t.includes("Maker"))).toBe(false);
    cleanup();
    register(false, undefined, undefined, true);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(metaText().filter((t) => t.includes("MakerA") || t.includes("MakerB"))).toHaveLength(2);
  });

  it("keep a yes/no field switched in its cell on every card as a live switch", async () => {
    register(false);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    const switches = screen.getAllByRole("switch", { name: "Featured" }) as HTMLInputElement[];
    expect(switches.map((s) => s.checked)).toEqual([true, false]);
    expect(document.querySelectorAll('[data-phone-control="featured"]')).toHaveLength(2);
  });

  it("show a resource that takes no change with no switch to flip", async () => {
    register(false, false);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
  });

  it("offer no edit sheet on a card whose only field to change is a switch it already shows", async () => {
    setListEditing("named");
    try {
      register(false, undefined, ["featured"]);
      await renderAt(paths.list("shop", "gadget"));
      await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
      expect(screen.getAllByRole("switch", { name: "Featured" })).toHaveLength(2);
      expect(document.querySelector("[data-phone-edit]")).toBeNull();
      cleanup();
      // With another field to change, the sheet stays.
      register(false, undefined, ["featured", "maker"]);
      await renderAt(paths.list("shop", "gadget"));
      await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
      expect(document.querySelectorAll("[data-phone-edit]")).toHaveLength(2);
    } finally {
      setListEditing("all");
    }
  });
});
