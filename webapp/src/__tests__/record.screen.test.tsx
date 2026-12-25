import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { setFormLayout } from "@/crud/formLayout";
import { registerResources } from "@/crud/registry";
import { ApiError } from "@/lib/api/client";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

/**
 * The record screen, end to end, on fixture entities.
 *
 * What it guards is how a record identifies itself and how it is read and edited in place. The id is the
 * one value on the screen the reader did not choose and cannot act on: it used to appear four times (in the
 * trail, under the name, spelled out in full beside it, and again as a field called "Reference"), and none
 * of the four could be copied. A reference showed the identifier it was given where the name of the thing
 * belongs. A refusal to read was worded as a deletion.
 *
 * Only the repository behind the screen is replaced, by a mock that records how it was asked.
 */
const ID = "c4508048-9750-4fe5-b86a-5c6ee5489960";
const REGION_ID = "1b0a6d2f-3c44-4a91-9f0e-77c2ab1d5e83";
const FLAT_REGION_ID = "9d2e41aa-5b7c-4c1e-8f30-0a6b6f1c2d77";

const territorySchema = z.object({
  id: z.string(),
  name: z.string().describe("Territory name"),
  isocode: z.string().describe("ISO 3166-1 code (unique)"),
  phonecode: z.number().int().describe("International dialing code"),
});
const regionSchema = z.object({
  id: z.string(),
  name: z.string(),
  territory_id: z.string().uuid(),
});

const meta = { created_at: "2026-08-12T09:00:00Z", updated_at: "2026-08-27T09:00:00Z" };
const TERRITORY = { id: ID, name: "Malaysia", isocode: "MY", phonecode: 60, metadata: meta };
const REGION = { id: REGION_ID, name: "Selangor", territory_id: ID, metadata: meta };
// A flat-column record: the stamps are top-level columns and `metadata` is the store's own free-form object.
const FLAT_REGION = {
  id: FLAT_REGION_ID,
  name: "Riau",
  territory_id: ID,
  created_at: "2026-08-12T09:00:00Z",
  updated_at: "2026-08-27T09:00:00Z",
  metadata: { store: { example: true } },
};

const emptyPage = (data: unknown[]) => ({
  data,
  total: data.length,
  page: 1,
  limit: 25,
  totalPages: 1,
  hasNext: false,
  hasPrev: false,
});
const repositoryOf = (record: { id: string }) => ({
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  record,
});
const territories = repositoryOf(TERRITORY);
const regions = repositoryOf(REGION);
// An edit made in place is a patch through the generated service, not a write through the repository.
const territoryService = { patch: vi.fn() };
const regionService = { patch: vi.fn() };

beforeAll(async () => {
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
      "/src/generated/geo/domain/entity/Territory.schema.ts": {
        territorySchema,
        createTerritorySchema: territorySchema.omit({ id: true }),
        updateTerritorySchema: territorySchema.partial(),
      },
      "/src/generated/geo/domain/entity/Region.schema.ts": {
        regionSchema,
        createRegionSchema: regionSchema.omit({ id: true }),
        updateRegionSchema: regionSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/geo/infrastructure/repository/TerritoryRepositoryImpl.ts": {
        getTerritoryRepository: () => territories,
      },
      "/src/generated/geo/infrastructure/repository/RegionRepositoryImpl.ts": {
        getRegionRepository: () => regions,
      },
    },
    apiClients: {
      "/src/generated/geo/infrastructure/api/TerritoryApiClient.ts": {
        getTerritoryApiClient: () => territoryService,
      },
      "/src/generated/geo/infrastructure/api/RegionApiClient.ts": {
        getRegionApiClient: () => regionService,
      },
    },
    allSchemaPaths: [
      "/src/generated/geo/domain/entity/Territory.schema.ts",
      "/src/generated/geo/domain/entity/Region.schema.ts",
    ],
    configs: new Map(),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "geo",
        name: "Geography",
        sections: [
          {
            label: "Places",
            items: [
              { key: "territory", label: "Territories" },
              { key: "region", label: "Regions" },
            ],
          },
        ],
      },
    ],
  });

  // The record and create screens are lazy route chunks. Whichever test visits one first would pay for
  // transforming its whole module graph inside its own budget and read like a failure of the screen.
  await Promise.all([
    import("@/crud/pages/RecordDetailPage"),
    import("@/crud/pages/RecordCreatePage"),
  ]);
}, 60_000);

beforeEach(() => {
  for (const repo of [territories, regions]) {
    repo.findById.mockReset().mockImplementation(async (id: string) => {
      const found = [TERRITORY, REGION, FLAT_REGION].find((r) => r.id === id);
      return found ? { ...found } : undefined;
    });
    repo.findAll.mockReset().mockResolvedValue(emptyPage([TERRITORY]));
    repo.count.mockReset().mockResolvedValue(1);
    repo.update.mockReset();
    repo.create.mockReset().mockResolvedValue({ id: "new" });
  }
  for (const svc of [territoryService, regionService]) {
    svc.patch.mockReset().mockImplementation(async (id: string, body: object) => ({
      ...TERRITORY,
      id,
      ...body,
    }));
  }
});

afterEach(() => {
  cleanup();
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
        {/* main.tsx mounts the modals manager around the router. */}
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

const named = async (text: string) =>
  waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0), { timeout: 5000 });

/** A value as the record's form shows it, not the band or the context pane. */
const inDetails = (text: string) => {
  const el = screen.getAllByText(text).find((e) => e.closest("form"));
  if (!el) throw new Error(`"${text}" is not in Details`);
  return el;
};

describe("a record that cannot be read", () => {
  it("says a refusal is a refusal, not a deleted record", async () => {
    territories.findById.mockRejectedValue(new ApiError(403, "refused"));
    await renderAt(paths.record("geo", "territory", ID));
    await screen.findByText(/You can't see this territory/i, undefined, { timeout: 5000 });
    expect(screen.queryByText(/no longer exists/i)).toBeNull();
  });

  it("says a record the server cannot find is gone", async () => {
    territories.findById.mockRejectedValue(new ApiError(404, "not found"));
    await renderAt(paths.record("geo", "territory", ID));
    await screen.findByText(/no longer exists/i, undefined, { timeout: 5000 });
  });
});

describe("a wired record screen", () => {
  it("names the record in the trail instead of addressing it", async () => {
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");
    // The trail is the one crumb whose label the URL cannot supply, so it read as the raw id until the
    // record it points at was actually asked for.
    expect(screen.queryByText(ID)).toBe(null);
  });

  it("hands over the full id from its menu without printing any of it", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");

    // The id is for pasting, not reading: not a fragment of it is on the screen, and the menu copies it whole.
    expect(screen.queryByText(ID.slice(0, 8))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Copy ID" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(ID));
  });

  it("drops the identity row that had no field behind it", async () => {
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");
    // "Reference" labelled a truncated id, which is not a property of the record, and its edit control
    // wrote to no column.
    expect(screen.queryByText("Reference")).toBe(null);
  });

  it("shows the schema's fields and what the server recorded", async () => {
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");
    expect(screen.getAllByText("Isocode").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Phonecode").length).toBeGreaterThan(0);
    expect(screen.getByText("Created")).toBeTruthy();
  });

  it("explains a field with the schema's own words, and only when they add something", async () => {
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");
    expect(screen.getByTitle("ISO 3166-1 code (unique)")).toBeTruthy();
    expect(screen.getByTitle("International dialing code")).toBeTruthy();
    // "Territory name" on a row already labelled "Name" is the label twice, so it is not shown: an
    // explanation on every row teaches people to skip them.
    expect(screen.queryByTitle("Territory name")).toBe(null);
  });

  it("edits a field with the input its type calls for, and saves on leaving it", async () => {
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");

    fireEvent.click(inDetails("60"));

    // An integer edits as a number: Mantine's number input announces itself as one.
    const input = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>('input[inputmode="decimal"]');
      if (!el) throw new Error("phonecode did not open a number input");
      return el;
    });
    expect(input.value).toBe("60");

    fireEvent.change(input, { target: { value: "62" } });
    fireEvent.blur(input);

    // No Save button: leaving the field is the commit, and it reaches the service as a patch of that
    // one field.
    await waitFor(() => expect(territoryService.patch).toHaveBeenCalled());
    expect(territoryService.patch).toHaveBeenCalledWith(ID, { phonecode: 62 });
    expect(screen.queryByText("Save")).toBe(null);
  });

  it("says a refused edit on the field it was refused for", async () => {
    territoryService.patch.mockRejectedValue(
      new ApiError(422, "invalid", { phonecode: "This field must be a whole number" }),
    );
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");

    fireEvent.click(inDetails("60"));
    const input = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>('input[inputmode="decimal"]');
      if (!el) throw new Error("phonecode did not open a number input");
      return el;
    });
    fireEvent.change(input, { target: { value: "62" } });
    fireEvent.blur(input);

    expect(
      await screen.findByText("This field must be a whole number", undefined, { timeout: 5000 }),
    ).toBeTruthy();
  });

  it("reads a reference as the record it points at", async () => {
    await renderAt(paths.record("geo", "region", REGION_ID));
    await named("Selangor");

    // The row is headed "Territory", so it has to hold a territory. It held the uuid: every read cell went
    // through the list's formatter, which has no case for a reference and so printed what it was given.
    await named("Malaysia");
    expect(screen.queryByText(ID)).toBe(null);
  });

  it("opens the referenced record without stealing the click that edits the field", async () => {
    await renderAt(paths.record("geo", "region", REGION_ID));
    await named("Malaysia");

    // A record lives under its group, so the link is built from the menu rather than from the resource
    // name alone.
    expect(screen.getAllByLabelText("Open Malaysia")[0]?.getAttribute("href")).toBe(
      paths.record("geo", "territory", ID),
    );

    // The label itself is not the link, because the row it sits in is an editor: clicking the value
    // still opens the territory picker.
    expect(document.querySelector("form [role=combobox]")).toBeNull();
    fireEvent.click(inDetails("Malaysia"));
    await waitFor(() => expect(document.querySelector("form [role=combobox]")).toBeTruthy());
  });
});

describe("the collections hanging off a record", () => {
  it("are counted once, on their tab, and not again in a Related list beside the record", async () => {
    await renderAt(paths.record("geo", "territory", ID));
    await named("Malaysia");
    // The territory's regions have a tab, which carries their count...
    const tab = await screen.findByRole("tab", { name: /Regions/ });
    await waitFor(() => expect(within(tab).getByText("1")).toBeTruthy());
    // ...so the context pane does not list them a second time.
    expect(screen.queryByText("Related")).toBeNull();
  });
});

describe("a record's history", () => {
  const openHistory = async () => {
    fireEvent.click(await screen.findByRole("tab", { name: "History" }));
  };

  it("reads the stamps from the audit metadata of a Backbone record", async () => {
    await renderAt(paths.record("geo", "region", REGION_ID));
    await named("Selangor");
    await openHistory();
    await screen.findByText("Selangor created", undefined, { timeout: 5000 });
    expect(screen.getByText("Selangor updated")).toBeTruthy();
    expect(screen.queryByText(/No history recorded/)).toBeNull();
  });

  it("reads the stamps from the columns of a flat-column record, whose metadata is not an audit object", async () => {
    // It said "This record carries no created, updated, or deleted stamp from the server" about a record
    // that carries both: the history was read from `metadata` alone.
    await renderAt(paths.record("geo", "region", FLAT_REGION_ID));
    await named("Riau");
    await openHistory();
    await screen.findByText("Riau created", undefined, { timeout: 5000 });
    expect(screen.getByText("Riau updated")).toBeTruthy();
    expect(screen.queryByText(/No history recorded/)).toBeNull();
  });
});

describe("the create screen in the label-left layout", () => {
  afterEach(() => setFormLayout("stacked"));

  it("stands its section card on the page, with no completeness rail, and its actions in a bar at the foot", async () => {
    setFormLayout("label-left");
    await renderAt(paths.create("geo", "territory"));
    await screen.findByRole("textbox", { name: /^Name/ }, { timeout: 5000 });
    // every field is a row with its label on the left, tagged required
    expect(screen.getAllByText("Required").length).toBeGreaterThan(0);
    expect(screen.queryByText("This record")).toBeNull();
    const bar = document.querySelector("[data-create-footer]") as HTMLElement;
    expect(within(bar).getByRole("button", { name: /^Cancel/ })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: /territory/i })).toBeTruthy();
  });
});

describe("the create screen", () => {
  it("is laid out with the typed inputs the schema calls for", async () => {
    await renderAt(paths.create("geo", "territory"));
    await waitFor(() => expect(screen.getAllByText("New territory").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    // An integer is a number field rather than another text box.
    await waitFor(() => expect(document.querySelector('input[inputmode="decimal"]')).toBeTruthy());
  });

  const nameBox = async () =>
    (await screen.findByRole("textbox", { name: /^Name/ }, { timeout: 5000 })) as HTMLInputElement;
  const cancelButton = () => screen.findByRole("button", { name: /^Cancel/ });

  it("leaves an untouched form at once", async () => {
    const router = await renderAt(paths.create("geo", "territory"));
    await nameBox();
    fireEvent.click(await cancelButton());
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(paths.list("geo", "territory")),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before leaving what was typed, and stays when told to", async () => {
    const router = await renderAt(paths.create("geo", "territory"));
    fireEvent.change(await nameBox(), { target: { value: "Atlantis" } });
    fireEvent.click(await cancelButton());
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("What you typed on this page is not saved");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Cancel/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe(paths.create("geo", "territory"));
    expect((await nameBox()).value).toBe("Atlantis");

    fireEvent.click(await cancelButton());
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Leave" }),
    );
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(paths.list("geo", "territory")),
    );
  });
});
