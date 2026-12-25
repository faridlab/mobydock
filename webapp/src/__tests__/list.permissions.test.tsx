import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { setCallerGrants } from "@/auth/callerGrants";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { gadgetFields, generatedSources } from "@/test/fixtures";

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * What a caller sees on a list and at the doors of its screens, by the permissions of their role: the
 * resource keeps the generated defaults (`gadget:read`, `:create`, `:update`, `:delete`, ...), so a role
 * that may only read gets a list with no "New …", no selection column, no Edit or Delete, and a deep link
 * to the create screen lands on not-found.
 */
const held = vi.hoisted(() => ({ set: new Set<string>() }));
vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((p) => held.set.has(p)),
);

const part = (id: string, qty: number) => ({ id, label: `Part ${id}`, qty });
const rows = [
  {
    id: "g-1",
    name: "Anvil",
    sku: "AN-1",
    price_amount: 100,
    stock: 3,
    status: "active",
    maker: "A",
    parts: [part("p1", 3)],
  },
  {
    id: "g-2",
    name: "Bellows",
    sku: "BE-2",
    price_amount: 50,
    stock: 9,
    status: "paused",
    maker: "B",
    parts: [part("p2", 9)],
  },
];
const repo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn() };
// `getDeleted` makes the gadget soft-deleted, so it has a trash.
const service = {
  aggregate: vi.fn(),
  bulkDelete: vi.fn(),
  bulkUpdate: vi.fn(),
  getDeleted: vi.fn(),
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
  registerResources(
    buildResources(
      generatedSources(
        [
          {
            module: "fixture_shop",
            entity: "Gadget",
            schema: gadgetFields.extend({ parts: z.array(z.any()).optional() }),
            repository: repo,
            service,
          },
        ],
        // Each gadget has one part, whose quantity edits in the gadget's own row.
        new Map<string, Record<string, unknown>>([
          [
            "gadget",
            {
              nested: {
                include: "parts",
                of: (row: Record<string, unknown>) => row.parts,
                noun: { one: "part", many: "parts" },
                key: (c: Record<string, unknown>) => String(c.id),
                title: (c: Record<string, unknown>) => String(c.label),
                showSingle: false,
                columns: [
                  {
                    id: "qty",
                    header: "Qty",
                    numeric: true,
                    child: (c: Record<string, unknown>) => `Q${String(c.qty)}`,
                    parent: (all: readonly Record<string, unknown>[]) => `Q${String(all[0]?.qty)}`,
                    edit: {
                      kind: "number",
                      value: (c: Record<string, unknown>) => Number(c.qty),
                      save: vi.fn(),
                    },
                  },
                ],
              },
            },
          ],
        ]),
      ),
    ).resources,
  );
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
  // jsdom lays nothing out: the list is given room, or it hides the columns that matter least.
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 20, top: 0, left: 0, right: 1400, bottom: 20, x: 0, y: 0 }) as DOMRect;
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

/** The caller holds exactly `permissions`, for the router's guards and for the engine's plain functions. */
async function renderAt(path: string, permissions: string[]) {
  held.set = new Set(permissions);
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

const list = () => paths.list("shop", "gadget");
const created = () => screen.queryByRole("button", { name: /^New gadget$/i });
const rowMenu = async () => {
  fireEvent.click((await screen.findAllByRole("button", { name: "Row actions" }))[0]);
  await waitFor(() =>
    expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0),
  );
  return Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) =>
    e.textContent?.trim(),
  );
};

describe("a list for a caller who holds every action", () => {
  const all = [
    "gadget:read",
    "gadget:create",
    "gadget:update",
    "gadget:delete",
    "gadget:restore",
    "gadget:purge",
  ];

  it("offers New, a selection column and Edit, Duplicate and Delete on a row", async () => {
    await renderAt(list(), all);
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(created()).toBeTruthy();
    expect(document.querySelectorAll('tbody input[type="checkbox"]').length).toBeGreaterThan(0);
    const items = await rowMenu();
    expect(items).toEqual(expect.arrayContaining(["View", "Edit", "Duplicate", "Delete"]));
  });
});

describe("a list for a caller who may only read", () => {
  it("has no New, no selection column, and only View on a row", async () => {
    await renderAt(list(), ["gadget:read"]);
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(created()).toBeNull();
    expect(document.querySelectorAll('tbody input[type="checkbox"]').length).toBe(0);
    const items = await rowMenu();
    expect(items).toContain("View");
    for (const word of ["Edit", "Duplicate", "Delete"]) expect(items).not.toContain(word);
  });

  it("edits a part's value in its cell only with update", async () => {
    await renderAt(list(), ["gadget:read"]);
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(document.querySelectorAll("[data-editable-cell]").length).toBe(0);
    expect(document.querySelector('[aria-label*="Part p1"]')).toBeNull();
    cleanup();
    await renderAt(list(), ["gadget:read", "gadget:update"]);
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    await waitFor(() => expect(document.querySelector('[aria-label*="Part p1"]')).toBeTruthy());
  });

  it("offers Edit again once update is held, and still no Delete", async () => {
    await renderAt(list(), ["gadget:read", "gadget:update"]);
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    const items = await rowMenu();
    expect(items).toContain("Edit");
    expect(items).not.toContain("Delete");
  });

  it("offers New with create alone", async () => {
    await renderAt(list(), ["gadget:read", "gadget:create"]);
    await waitFor(() => expect(created()).toBeTruthy());
  });
});

describe("the trash", () => {
  /** Whether the list's ⋮ menu offers the trash. */
  const trashOffered = async () => {
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByLabelText("More list options"));
    await screen.findByText(/^(Choose columns|Hide column picker)/, undefined, { timeout: 5000 });
    return Array.from(document.querySelectorAll('[role="menuitem"]')).some(
      (e) => e.textContent?.trim() === "Trash",
    );
  };

  it("is offered to a caller who may restore from it or delete for good", async () => {
    await renderAt(list(), ["gadget:read", "gadget:delete", "gadget:restore"]);
    expect(await trashOffered()).toBe(true);
    cleanup();
    await renderAt(list(), ["gadget:read", "gadget:purge"]);
    expect(await trashOffered()).toBe(true);
  });

  it("is not offered to a caller who could only look at it", async () => {
    await renderAt(list(), ["gadget:read", "gadget:update", "gadget:delete"]);
    expect(await trashOffered()).toBe(false);
  });
});

describe("a deep link", () => {
  it("to the create screen lands on not-found without create, and opens with it", async () => {
    await renderAt(paths.create("shop", "gadget"), ["gadget:read"]);
    expect(await screen.findByText("Nothing to see here")).toBeTruthy();
    cleanup();
    await renderAt(paths.create("shop", "gadget"), ["gadget:read", "gadget:create"]);
    expect(await screen.findByLabelText("Name")).toBeTruthy();
    expect(screen.queryByText("Nothing to see here")).toBeNull();
  });

  it("to a list lands on not-found without read", async () => {
    await renderAt(list(), ["gadget:create"]);
    expect(await screen.findByText("Nothing to see here")).toBeTruthy();
  });
});

describe("a record for a caller by what they may do", () => {
  const open = async (permissions: string[]) => {
    await renderAt(paths.record("shop", "gadget", "g-1"), permissions);
    fireEvent.click(await screen.findByRole("button", { name: "More" }, { timeout: 5000 }));
    await screen.findByText("Copy ID");
    return {
      menu: Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) =>
        e.textContent?.trim(),
      ),
      hint: screen.queryByText(/click a value to edit it in place/),
    };
  };

  it("offers Duplicate, Delete and in-place editing to a caller who may", async () => {
    const { menu, hint } = await open([
      "gadget:read",
      "gadget:create",
      "gadget:update",
      "gadget:delete",
    ]);
    expect(menu).toEqual(expect.arrayContaining(["Duplicate", "Delete"]));
    expect(hint).toBeTruthy();
  });

  it("offers neither, and says nothing of editing in place, to a caller who may only read", async () => {
    const { menu, hint } = await open(["gadget:read"]);
    expect(menu).not.toContain("Duplicate");
    expect(menu).not.toContain("Delete");
    expect(hint).toBeNull();
  });
});
