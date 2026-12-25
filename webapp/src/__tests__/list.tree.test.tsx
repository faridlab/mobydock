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
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { generatedSources, teamFields } from "@/test/fixtures";

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

/**
 * A hierarchy's list read as its tree, end to end on the shared fixtures: it opens on its top level, a row says
 * what it holds in the resource's own words (read through `enrich`, as a table row is), the search box narrows
 * the tree, and the resource's calm line (`notice`) stands over the list. Only the repository is mocked.
 */

const teams = [
  { id: "t-1", name: "Operations", parent_id: null },
  { id: "t-2", name: "Night shift", parent_id: "t-1" },
  { id: "t-3", name: "Loading dock", parent_id: "t-2" },
  { id: "t-4", name: "Finance", parent_id: null },
];
const teamRepo = {
  findAll: vi.fn(async () => ({
    data: teams,
    total: teams.length,
    page: 1,
    limit: 100,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  })),
  findById: vi.fn(),
  count: vi.fn(async () => teams.length),
  delete: vi.fn(),
};
const people: Record<string, number> = { "t-1": 12, "t-2": 5, "t-3": 2, "t-4": 3 };

function TeamNotice() {
  return <p data-notice>Two teams have no lead yet.</p>;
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
  const built = buildResources(
    generatedSources(
      [{ module: "fixture_ship", entity: "Team", schema: teamFields, repository: teamRepo }],
      new Map<string, Record<string, unknown>>([
        [
          "team",
          {
            defaultView: "Tree",
            enrich: async (rows: Record<string, unknown>[]) =>
              Object.fromEntries(rows.map((r) => [String(r.id), { people: people[String(r.id)] }])),
            treeFacts: (row: Record<string, unknown>, children: number) =>
              `${row.people} people${children ? ` · ${children} teams` : ""}`,
            notice: TeamNotice,
            emptyHint: "list.empty.trash",
            // A move of the resource's own that asks to be in a row's menu.
            actions: [
              { id: "archive", label: "Archive", inMenu: true, run: async () => undefined },
            ],
            // A column of the resource's own, worked out from the whole row.
            formats: {
              headcount: (_: unknown, row: Record<string, unknown>) => `${row.people} people`,
            },
          },
        ],
      ]),
    ),
  );
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "ship",
        name: "Shipping",
        sections: [{ label: "Shipping", items: [{ key: "team", label: "Teams" }] }],
      },
    ],
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderAt(url: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [url] }) });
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

const rowsDrawn = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-tree-row]")).map(
    (el) => el.dataset.treeRow,
  );

describe("a hierarchy's list read as its tree", () => {
  it("opens on its top level, each row saying what it holds in the resource's words", async () => {
    await renderAt(paths.list("ship", "team"));
    await waitFor(() => expect(rowsDrawn()).toEqual(["t-1", "t-4"]));
    const facts = Array.from(document.querySelectorAll("[data-tree-facts]")).map(
      (el) => el.textContent,
    );
    expect(facts).toEqual(["12 people · 1 teams", "3 people"]);
  });

  it("narrows to what the search box finds, keeping the rows above each match", async () => {
    await renderAt(paths.list("ship", "team"));
    await waitFor(() => expect(rowsDrawn()).toEqual(["t-1", "t-4"]));
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "dock" } });
    await waitFor(() => expect(rowsDrawn()).toEqual(["t-1", "t-2", "t-3"]));
  });

  it("stands the resource's calm line over the list", async () => {
    await renderAt(paths.list("ship", "team"));
    expect(await screen.findByText("Two teams have no lead yet.")).toBeTruthy();
  });

  it("draws a column of the resource's own (a format that names no field) in the table", async () => {
    await renderAt(paths.list("ship", "team"));
    await waitFor(() => expect(rowsDrawn()).toEqual(["t-1", "t-4"]));
    fireEvent.click(screen.getByText("Table"));
    expect(await screen.findByRole("columnheader", { name: "Headcount" })).toBeTruthy();
    expect(await screen.findByText("12 people")).toBeTruthy();
  });
});

describe("a tree with no record at all", () => {
  it("says so with the resource's sentence and a button to make the first one", async () => {
    const none = { data: [], total: 0, page: 1, limit: 100, totalPages: 0 };
    teamRepo.findAll.mockResolvedValue({ ...none, hasNext: false, hasPrev: false });
    teamRepo.count.mockResolvedValue(0);
    const full = { ...none, data: teams, total: teams.length, totalPages: 1 };
    try {
      await renderAt(paths.list("ship", "team"));
      const hint = await screen.findByText("Trash is empty");
      const block = hint.closest("[data-size]") as HTMLElement;
      expect(block, "not the empty state").toBeTruthy();
      expect(within(block).getByRole("button", { name: /team/i })).toBeTruthy();
      expect(document.querySelector("[data-tree]")).toBeNull();
      expect(screen.queryByText("Nothing on record yet.")).toBeNull();
    } finally {
      teamRepo.findAll.mockResolvedValue({ ...full, hasNext: false, hasPrev: false });
      teamRepo.count.mockResolvedValue(teams.length);
    }
  });
});

describe("a tree row's menu", () => {
  const menuOf = async (id: string) => {
    await waitFor(() => expect(rowsDrawn()).toContain(id));
    const row = document.querySelector(`[data-tree-row="${id}"]`) as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Row actions" }));
    await screen.findByRole("menu");
    return Array.from(document.querySelectorAll('[role="menuitem"]')).map((e) =>
      e.textContent?.trim(),
    );
  };

  it("offers the table row's own items, the resource's moves and Add child", async () => {
    await renderAt(paths.list("ship", "team"));
    const items = await menuOf("t-1");
    expect(items).toEqual(["View", "Edit", "Archive", "Add child", "Duplicate", "Delete"]);
  });

  it("is drawn on every row, and not in the narrow tree beside a record", async () => {
    await renderAt(paths.list("ship", "team"));
    await waitFor(() => expect(rowsDrawn()).toEqual(["t-1", "t-4"]));
    expect(document.querySelectorAll("[data-tree-menu]")).toHaveLength(2);
  });

  it("opens the create form with the row as the parent from Add child", async () => {
    const router = await renderAt(paths.list("ship", "team"));
    await menuOf("t-1");
    fireEvent.click(screen.getByText("Add child"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/ship/team/new"));
    expect(router.state.location.search).toMatchObject({ parent: "t-1" });
  });

  it("opens the record from View", async () => {
    const router = await renderAt(paths.list("ship", "team"));
    await menuOf("t-4");
    fireEvent.click(screen.getByText("View"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/ship/team/t-4"));
  });
});

describe("the tree's view switch on a phone", () => {
  const desktop = window.matchMedia;
  beforeAll(() => {
    window.matchMedia = (q: string) =>
      ({ ...desktop(q), matches: q.includes("max-width") }) as MediaQueryList;
  });
  afterAll(() => {
    window.matchMedia = desktop;
  });

  it("has a row of its own, so Sort and Filter keep their words", async () => {
    await renderAt(paths.list("ship", "team"));
    const table = await screen.findByRole("tab", { name: "Table" });
    const sort = await screen.findByRole("button", { name: /^Sort/ });
    const switcher = table.closest('[role="tablist"]') as HTMLElement;
    expect(sort.parentElement?.contains(switcher)).toBe(false);
  });
});
