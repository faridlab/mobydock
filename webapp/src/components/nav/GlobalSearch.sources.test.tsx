import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openPalette, SearchPalette } from "@/components/nav/GlobalSearch";
import { setLocale } from "@/lib/i18n/core";
import { resetMenu, setMenu } from "@/menu";
import { setSearchSources } from "@/shell/search";

const caller = vi.hoisted(() => ({ may: new Set<string>() }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    status: "authenticated",
    can: (permission?: string) => permission === undefined || caller.may.has(permission),
    runs: () => true,
  }),
}));

configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  setSearchSources([]);
  resetMenu();
  caller.may = new Set();
});

const find = vi.fn(async (query: string) =>
  [{ id: "p1", label: "Ada Lovelace", description: "ada", to: "/people/p1" }].filter((hit) =>
    hit.label.toLowerCase().includes(query.toLowerCase()),
  ),
);

async function openedPalette(withSources: boolean) {
  setLocale("en");
  setMenu({
    apps: [
      {
        id: "desk",
        name: "Desk",
        sections: [
          {
            label: "Reports",
            items: [
              {
                key: "weekly",
                label: "Weekly digest",
                to: "/desk/weekly",
                permission: "desk.read",
              },
              { key: "audit", label: "Audit trail", to: "/desk/audit", permission: "audit.read" },
            ],
          },
        ],
      },
    ],
  });
  if (withSources) {
    setSearchSources([
      {
        key: "directory",
        group: () => "People",
        allowed: () => caller.may.has("people.read"),
        find,
      },
    ]);
  }
  const root = createRootRoute({ component: SearchPalette });
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </MantineProvider>,
  );
  act(() => openPalette());
  return await screen.findByPlaceholderText(/^Search screens/);
}

/** The text of each entry the palette lists. */
const entries = () =>
  Array.from(document.querySelectorAll("[data-palette-action]")).map((el) => el.textContent);

// First in the file: the palette's store outlives a test, and this one needs it never opened.
describe("the menu's conditions", () => {
  it("are not read before the palette is first opened", async () => {
    const when = vi.fn(() => true);
    setLocale("en");
    setMenu({
      apps: [
        {
          id: "desk",
          name: "Desk",
          sections: [
            { label: "Reports", items: [{ key: "weekly", label: "Weekly", to: "/w", when }] },
          ],
        },
      ],
    });
    const root = createRootRoute({ component: SearchPalette });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    render(
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(when).not.toHaveBeenCalled();
    act(() => openPalette());
    await waitFor(() => expect(entries()).toContain("WeeklyDesk"));
  });
});

describe("the search palette's extra sources", () => {
  it("lists a menu screen of the product's own, only for a caller who may open it", async () => {
    caller.may = new Set(["desk.read"]);
    const box = await openedPalette(false);
    fireEvent.change(box, { target: { value: "digest" } });
    await waitFor(() =>
      expect(entries().some((text) => text?.startsWith("Weekly digest"))).toBe(true),
    );
    fireEvent.change(box, { target: { value: "audit" } });
    await waitFor(() => expect(entries()).toEqual([]));
  });

  it("looks up a source's records as the person types, and shows them under its heading", async () => {
    caller.may = new Set(["people.read"]);
    const box = await openedPalette(true);
    fireEvent.change(box, { target: { value: "lovelace" } });
    await waitFor(() => expect(entries()).toContain("Ada Lovelaceada"));
    expect(find).toHaveBeenCalledWith("lovelace");
  });

  it("never asks a source the caller may not read", async () => {
    find.mockClear();
    const box = await openedPalette(true);
    fireEvent.change(box, { target: { value: "lovelace" } });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(find).not.toHaveBeenCalled();
    expect(entries()).toEqual([]);
  });
});
