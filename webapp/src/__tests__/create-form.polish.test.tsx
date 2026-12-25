import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { fillOf, paths } from "@/paths";
import { buildRouter } from "@/router";
import { generatedSources, teamFields } from "@/test/fixtures";

/**
 * The create screen's finishing touches, on the shared fixtures: no side card or "fill in the rest later" line
 * when every field is required, no keyboard chip beside Cancel on a touch screen, and a tree's "Add child"
 * arriving with the parent already chosen (`?parent=`). Only the repository is mocked.
 */

// Every field is required: the side card and the line under the title have nothing to say.
const stampFields = z.object({ id: z.string(), name: z.string(), code: z.string() });
// One is optional: both are drawn.
const memoFields = z.object({
  id: z.string(),
  name: z.string(),
  tag: z.string().nullable().optional(),
});

const page = {
  data: [],
  total: 0,
  page: 1,
  limit: 25,
  totalPages: 0,
  hasNext: false,
  hasPrev: false,
};
const repo = () => ({
  findAll: vi.fn().mockResolvedValue(page),
  findById: vi.fn().mockResolvedValue(undefined),
  count: vi.fn().mockResolvedValue(0),
  create: vi.fn().mockResolvedValue({ id: "new" }),
});
const stamps = repo();
const memos = repo();
const teams = repo();

beforeAll(() => {
  window.scrollTo = () => {};
  const built = buildResources(
    generatedSources([
      { module: "fixture_ship", entity: "Stamp", schema: stampFields, repository: stamps },
      { module: "fixture_ship", entity: "Memo", schema: memoFields, repository: memos },
      { module: "fixture_ship", entity: "Team", schema: teamFields, repository: teams },
    ]),
  );
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "ship",
        name: "Shipping",
        sections: [
          {
            label: "Shipping",
            items: [
              { key: "stamp", label: "Stamps" },
              { key: "memo", label: "Memos" },
              { key: "team", label: "Teams" },
            ],
          },
        ],
      },
    ],
  });
});

afterEach(cleanup);

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderCreate(url: string) {
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [url] }) });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  // The route is lazy: its chunk loads on first visit.
  await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy(), { timeout: 20_000 });
}

/** A phone: nothing hovers and the finger is the pointer. */
function touchScreen() {
  const before = window.matchMedia;
  window.matchMedia = (q: string) =>
    ({
      matches: q.includes("hover: none") && q.includes("pointer: coarse"),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  onTestFinished(() => {
    window.matchMedia = before;
  });
}

describe("a create screen whose fields are all required", { timeout: 45_000 }, () => {
  it("leaves out the side card and the line that says the rest can be filled in later", async () => {
    await renderCreate(paths.create("ship", "stamp"));
    expect(screen.queryByText("This record")).toBeNull();
    expect(screen.queryByText(/are required/)).toBeNull();
    expect(screen.queryByText(/Fill in what you know now/)).toBeNull();
    expect(document.querySelector(".bb-rail")).toBeNull();
  });

  it("keeps both where some field is optional", async () => {
    await renderCreate(paths.create("ship", "memo"));
    expect(screen.getByText("This record")).toBeTruthy();
    expect(screen.getByText(/1 of 2 fields are required/)).toBeTruthy();
    expect(screen.getByText(/Fill in what you know now/)).toBeTruthy();
  });
});

describe("the keyboard chip beside Cancel", { timeout: 45_000 }, () => {
  it("is drawn for a pointer device", async () => {
    await renderCreate(paths.create("ship", "memo"));
    const cancel = screen.getByRole("button", { name: /Cancel/ });
    expect(cancel.querySelector("kbd")?.textContent).toBe("esc");
  });

  it("is left out on a touch screen, which has no key to press", async () => {
    touchScreen();
    await renderCreate(paths.create("ship", "memo"));
    const cancel = screen.getByRole("button", { name: /Cancel/ });
    expect(cancel.querySelector("kbd")).toBeNull();
    expect(document.querySelector("kbd")).toBeNull();
  });
});

describe("a create screen sent with fields filled in", { timeout: 45_000 }, () => {
  it("starts the named fields with the given text and sends them with the new record", async () => {
    memos.create.mockClear();
    await renderCreate(paths.createWith("ship", "memo", { name: "Dock plan" }));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Dock plan");
    fireEvent.click(screen.getByRole("button", { name: /^Create/ }));
    await waitFor(() => expect(memos.create).toHaveBeenCalled());
    expect(memos.create.mock.calls[0][0]).toMatchObject({ name: "Dock plan" });
  });

  it("reads only text values, so a number-looking one stays text and a list is left out", () => {
    expect(fillOf({ name: "42", count: 3, list: ["a"], nested: { a: "b" } })).toEqual({
      name: "42",
    });
    expect(fillOf("x")).toEqual({});
    expect(fillOf(undefined)).toEqual({});
  });
});

describe("a tree row's Add child", { timeout: 45_000 }, () => {
  it("opens the create form with the parent chosen, and sends it with the new record", async () => {
    await renderCreate(`${paths.createUnder("ship", "team", "t-1")}`);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Night shift" } });
    fireEvent.click(screen.getByRole("button", { name: /^Create/ }));
    await waitFor(() => expect(teams.create).toHaveBeenCalled());
    expect(teams.create.mock.calls[0][0]).toMatchObject({ name: "Night shift", parent_id: "t-1" });
  });

  it("reads a number-looking id as the text it is", async () => {
    teams.create.mockClear();
    await renderCreate(paths.createUnder("ship", "team", "42"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Dock" } });
    fireEvent.click(screen.getByRole("button", { name: /^Create/ }));
    await waitFor(() => expect(teams.create).toHaveBeenCalled());
    expect(teams.create.mock.calls[0][0].parent_id).toBe("42");
  });

  it("puts the parent over the one a duplicated record had", async () => {
    teams.create.mockClear();
    teams.findById.mockResolvedValueOnce({ id: "t-2", name: "Night shift", parent_id: "t-9" });
    await renderCreate(`${paths.duplicate("ship", "team", "t-2")}&parent=t-1`);
    await waitFor(() =>
      expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Night shift"),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Create/ }));
    await waitFor(() => expect(teams.create).toHaveBeenCalled());
    expect(teams.create.mock.calls[0][0]).toMatchObject({ name: "Night shift", parent_id: "t-1" });
  });

  it("ignores ?parent= on a resource that is not a tree", async () => {
    memos.create.mockClear();
    await renderCreate(`${paths.create("ship", "memo")}?parent=t-1`);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: /^Create/ }));
    await waitFor(() => expect(memos.create).toHaveBeenCalled());
    expect(memos.create.mock.calls[0][0]).not.toHaveProperty("parent_id");
  });
});
