import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

/**
 * What the create screen does with a form nobody filled in.
 *
 * The form seeds a text or relation field with `""`, because that is what an input will hold, and a
 * validator judges `""` as a value someone chose. Against a generated schema that produced two different
 * wrong answers on the same screen: an empty reference (`z.string().uuid()`) was reported as "Invalid
 * uuid", which describes a typo rather than a blank, and an empty `name` (`z.string().max(120)`, required
 * but with no minimum) was accepted outright and submitted, so the only thing standing between an empty
 * required field and the database was the server.
 *
 * Both are asserted here rather than in a unit test because the bug was in the seam: the schema, the
 * seeding and the resolver were each defensible alone.
 */
const gadgetSchema = z.object({
  id: z.string(),
  name: z.string().max(120),
  region_id: z.string().uuid(),
});
const regionSchema = z.object({ id: z.string(), name: z.string() });

const emptyPage = {
  data: [],
  total: 0,
  page: 1,
  limit: 25,
  totalPages: 0,
  hasNext: false,
  hasPrev: false,
};
const repositoryOf = () => ({
  findAll: vi.fn().mockResolvedValue(emptyPage),
  findById: vi.fn().mockResolvedValue(undefined),
  count: vi.fn().mockResolvedValue(0),
  create: vi.fn().mockResolvedValue({ id: "new" }),
});
const gadgets = repositoryOf();
const regions = repositoryOf();

beforeAll(() => {
  window.scrollTo = () => {};

  const built = buildResources({
    schemas: {
      "/src/generated/shop/domain/entity/Gadget.schema.ts": {
        gadgetSchema,
        createGadgetSchema: gadgetSchema.omit({ id: true }),
        updateGadgetSchema: gadgetSchema.partial(),
      },
      "/src/generated/shop/domain/entity/Region.schema.ts": {
        regionSchema,
        createRegionSchema: regionSchema.omit({ id: true }),
        updateRegionSchema: regionSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/shop/infrastructure/repository/GadgetRepositoryImpl.ts": {
        getGadgetRepository: () => gadgets,
      },
      "/src/generated/shop/infrastructure/repository/RegionRepositoryImpl.ts": {
        getRegionRepository: () => regions,
      },
    },
    apiClients: {},
    allSchemaPaths: [
      "/src/generated/shop/domain/entity/Gadget.schema.ts",
      "/src/generated/shop/domain/entity/Region.schema.ts",
    ],
    configs: new Map(),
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
              { key: "region", label: "Regions" },
            ],
          },
        ],
      },
    ],
  });
});

afterEach(() => {
  cleanup();
  gadgets.create.mockClear();
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderCreate() {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.create("shop", "gadget")] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
          })
        }
      >
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  // The route is lazy: its chunk loads on first visit, which takes more than waitFor's one-second default.
  await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy(), { timeout: 20_000 });
  return router;
}

describe("the create screen's own validator", { timeout: 45_000 }, () => {
  it("names an empty required field as required, and sends nothing", async () => {
    const router = await renderCreate();

    fireEvent.click(screen.getByRole("button", { name: /^Create / }));

    // Both fields, not just the one whose format happened to fail.
    await waitFor(() => expect(screen.getAllByText("This field is required").length).toBe(2));
    // The message an operator used to get for an untouched reference.
    expect(screen.queryByText(/Invalid uuid/i)).toBeNull();
    // And the record was never offered to the server: an empty name used to pass here and be rejected a
    // round trip later.
    expect(gadgets.create, "a blocked submit still wrote").not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(paths.create("shop", "gadget"));
  });

  it("says so when a required field is left, before anything is submitted", async () => {
    await renderCreate();

    // Nothing is wrong with a form you have not started.
    expect(screen.queryByText("This field is required")).toBeNull();

    // Tab into Name and out again without typing.
    const name = screen.getByLabelText("Name");
    fireEvent.focus(name);
    fireEvent.blur(name);

    // The field answers at the field, rather than waiting for the button.
    await waitFor(() =>
      expect(screen.getAllByText("This field is required").length).toBeGreaterThan(0),
    );
    expect(gadgets.create).not.toHaveBeenCalled();
  });

  it("clears the message as the field is filled in", async () => {
    await renderCreate();
    const name = screen.getByLabelText("Name");

    fireEvent.focus(name);
    fireEvent.blur(name);
    await waitFor(() =>
      expect(screen.getAllByText("This field is required").length).toBeGreaterThan(0),
    );

    fireEvent.change(name, { target: { value: "Pump" } });

    // A message that outlived the problem would read as a form you cannot fix.
    await waitFor(() => expect(screen.queryByText("This field is required")).toBeNull());
  });
});
