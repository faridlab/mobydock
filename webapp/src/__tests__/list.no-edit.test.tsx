import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { buildResources } from "@/crud/buildResources";
import { cellEditableFieldsOf, editableFieldsOf, whyReadOnly } from "@/crud/editability";
import { getResource, registerResources } from "@/crud/registry";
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
 * A resource that takes no generic change (`edits: false`), seen by a caller who holds every permission: its
 * records are read and deleted as usual, but no screen offers to change one: no Edit on a row or the record, no
 * bulk edit, and no field edited in place.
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
  },
  {
    id: "g-2",
    name: "Bellows",
    sku: "BE-2",
    price_amount: 50,
    stock: 9,
    status: "paused",
    maker: "B",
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

function register(edits: false | undefined) {
  registerResources(
    buildResources(
      generatedSources(
        [
          {
            module: "fixture_shop",
            entity: "Gadget",
            schema: gadgetFields,
            repository: repo,
            service,
          },
        ],
        new Map<string, Record<string, unknown>>(edits === false ? [["gadget", { edits }]] : []),
      ),
    ).resources,
  );
}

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

const rowMenu = async () => {
  fireEvent.click((await screen.findAllByRole("button", { name: "Row actions" }))[0]);
  await waitFor(() =>
    expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0),
  );
  return Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) =>
    e.textContent?.trim(),
  );
};

/** Ticks the first row's box, so the selection bar shows its moves. */
const selectFirst = async () => {
  const boxes = await screen.findAllByRole("checkbox", { name: /select row/i });
  fireEvent.click(boxes[0] as HTMLElement);
};

/** What the record page offers: its buttons' names and its "More" menu's items. */
const recordMoves = async () => {
  await screen.findByRole("button", { name: "More" });
  const buttons = screen.getAllByRole("button").map((b) => b.textContent?.trim());
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  await waitFor(() =>
    expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0),
  );
  const items = Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) =>
    e.textContent?.trim(),
  );
  return [...buttons, ...items];
};

describe("a resource that takes no generic change", () => {
  it("offers no Edit on a row, and still View, Duplicate and Delete", async () => {
    register(false);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    const items = await rowMenu();
    expect(items).toEqual(expect.arrayContaining(["View", "Duplicate", "Delete"]));
    expect(items).not.toContain("Edit");
  });

  it("offers no bulk edit on a selection, and still the bulk delete", async () => {
    register(false);
    await renderAt(paths.list("shop", "gadget"));
    await selectFirst();
    expect(await screen.findByRole("button", { name: /^Delete selected$/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Edit selected$/i })).toBeNull();
  });

  it("still offers Delete on the record page", async () => {
    register(false);
    await renderAt(paths.record("shop", "gadget", "g-1"));
    expect(await recordMoves()).toContain("Delete");
  });

  it("edits no field in place (list cell, side panel, record page) and gives no per-field reason", () => {
    held.set = new Set(ALL);
    setCallerGrants({ roles: ["staff"], permissions: held.set });
    register(false);
    const d = getResource("gadget");
    if (!d) throw new Error("gadget not registered");
    expect(editableFieldsOf(d).size).toBe(0);
    expect(cellEditableFieldsOf(d).size).toBe(0);
    expect(whyReadOnly(d, "name")).toBeUndefined();
  });

  it("offers Edit on a row and a selection, and fields in place, without the option", async () => {
    register(undefined);
    await renderAt(paths.list("shop", "gadget"));
    await waitFor(() => expect(screen.getAllByText("Anvil").length).toBeGreaterThan(0));
    expect(await rowMenu()).toContain("Edit");
    expect(editableFieldsOf(getResource("gadget") as never).size).toBeGreaterThan(0);
    cleanup();
    await renderAt(paths.list("shop", "gadget"));
    await selectFirst();
    expect(await screen.findByRole("button", { name: /^Edit selected$/i })).toBeTruthy();
  });
});
