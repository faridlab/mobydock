import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { usePanel } from "@/shell/panel";
import { generatedSources } from "@/test/fixtures";

/**
 * A row opens its record beside the list: the record's fields and the moves it offers, stepped through with J and
 * K, closed with Esc, and the record screen one click away. Only the repository and the verb transport are mocked.
 */
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

const verbs = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("@/crud/verbCall", async (original) => ({
  ...(await original<typeof import("@/crud/verbCall")>()),
  useVerbCall: () => ({
    mutateAsync: async (call: unknown) => {
      verbs.calls.push(call);
      return null;
    },
    error: null,
  }),
}));

const rows = [
  { id: "p-1", name: "Parcel one", note: "Fragile glass" },
  { id: "p-2", name: "Parcel two", note: "Books" },
];
const schema = z.object({ id: z.string(), name: z.string(), note: z.string() });
const repo = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), delete: vi.fn() };

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      // A wide screen: the panel stands beside the list rather than sliding over it.
      matches: q.includes("min-width"),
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
        [{ module: "fixture_ship", entity: "Parcel", schema, repository: repo }],
        new Map<string, Record<string, unknown>>([
          [
            "parcel",
            {
              actions: [
                {
                  id: "hold",
                  label: "Hold parcel",
                  verb: { path: (row: Record<string, unknown>) => `api/v1/parcels/${row.id}/hold` },
                  confirm: "It stays in the warehouse.",
                },
              ],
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
        sections: [{ label: "Catalog", items: [{ key: "parcel", label: "Parcels" }] }],
      },
    ],
  });
});

beforeEach(() => {
  usePanel.setState({ tabs: [], active: null, collapsed: false, siblings: {} });
  repo.findAll.mockReset().mockResolvedValue({
    data: rows,
    total: 2,
    page: 1,
    limit: 25,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });
  repo.findById.mockReset().mockImplementation(async (id: string) => rows.find((r) => r.id === id));
  repo.count.mockReset().mockResolvedValue(rows.length);
  verbs.calls.length = 0;
});

afterEach(cleanup);

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

/** Opens the list, clicks the first row's title and answers with the router and the panel once it is read. */
async function openFirst() {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.list("shop", "parcel")] }),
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
  fireEvent.click((await screen.findAllByText("Parcel one"))[0]);
  const panel = await screen.findByRole("complementary", { name: "Open records" });
  await within(panel).findByText("Fragile glass");
  return { router, panel };
}

const panelNow = () => screen.getByRole("complementary", { name: "Open records" });

describe("a record opened beside its list", () => {
  it("reads the record there, leaving the list the page in view", async () => {
    const { router, panel } = await openFirst();
    expect(router.state.location.pathname).toBe(paths.list("shop", "parcel"));
    expect(within(panel).getByRole("button", { name: "Open record" })).toBeTruthy();
  });

  it("opens the record screen from there", async () => {
    const { router, panel } = await openFirst();
    fireEvent.click(within(panel).getByRole("button", { name: "Open record" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(paths.record("shop", "parcel", "p-1")),
    );
  });

  it("steps to the next record with J and back with K", async () => {
    await openFirst();
    // Keys land on the page body, as they do when nothing in the page has focus.
    fireEvent.keyDown(document.body, { key: "j" });
    await within(panelNow()).findByText("Books");
    fireEvent.keyDown(document.body, { key: "k" });
    await within(panelNow()).findByText("Fragile glass");
  });

  it("does not step while the key is typing into a field", async () => {
    await openFirst();
    const field = document.body.appendChild(document.createElement("input"));
    try {
      fireEvent.keyDown(field, { key: "j" });
      expect(usePanel.getState().active).toBe("parcel:p-1");
    } finally {
      field.remove();
    }
  });

  it("closes on Esc", async () => {
    await openFirst();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("complementary", { name: "Open records" })).toBeNull(),
    );
  });

  it("offers the record's own move there, and sends it only once confirmed", async () => {
    const { panel } = await openFirst();
    fireEvent.click(within(panel).getByRole("button", { name: "Hold parcel" }));
    const ask = await screen.findByRole("dialog");
    expect(verbs.calls).toHaveLength(0);
    const buttons = within(ask).getAllByRole("button", { name: "Hold parcel" });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(verbs.calls).toHaveLength(1));
  });
});
