import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { usePanel } from "@/shell/panel";
import { wideWindow } from "@/test/fixtures";

/**
 * The create screen beside the record panel.
 *
 * An open record panel takes a third of the width, and a form squeezed into what was left shrank to a
 * sliver with its submit button cut off. The panel stands down while a record is being made, and the form
 * sits in a column whose width, not the window's, decides whether its side card stacks beneath it.
 */
// One field is optional: with every field required the side card has nothing to say and is left out.
const gadgetSchema = z.object({
  id: z.string(),
  name: z.string().max(120),
  tag: z.string().nullable().optional(),
});
const emptyPage = {
  data: [],
  total: 0,
  page: 1,
  limit: 25,
  totalPages: 0,
  hasNext: false,
  hasPrev: false,
};
const gadgets = {
  findAll: vi.fn().mockResolvedValue(emptyPage),
  findById: vi.fn().mockResolvedValue(undefined),
  count: vi.fn().mockResolvedValue(0),
  create: vi.fn().mockResolvedValue({ id: "new" }),
};

beforeAll(() => {
  window.scrollTo = () => {};
  const built = buildResources({
    schemas: {
      "/src/generated/shop/domain/entity/Gadget.schema.ts": {
        gadgetSchema,
        createGadgetSchema: gadgetSchema.omit({ id: true }),
        updateGadgetSchema: gadgetSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/shop/infrastructure/repository/GadgetRepositoryImpl.ts": {
        getGadgetRepository: () => gadgets,
      },
    },
    apiClients: {},
    allSchemaPaths: ["/src/generated/shop/domain/entity/Gadget.schema.ts"],
    configs: new Map(),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "shop",
        name: "Shop",
        sections: [{ label: "Catalog", items: [{ key: "gadget", label: "Gadgets" }] }],
      },
    ],
  });
});

beforeEach(() => usePanel.getState().reset());
afterEach(cleanup);

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderCreate() {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.create("shop", "gadget")] }),
  });
  await router.load();
  const view = render(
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
  // The route is lazy: its chunk loads on first visit, which takes more than waitFor's one-second default.
  await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy(), { timeout: 20_000 });
  return view;
}

describe("the create screen with a record panel open", { timeout: 45_000 }, () => {
  it("folds the panel away while the form is open, and brings it back when it closes", async () => {
    // Beside the screen, on a wide window; a phone's panel never comes back by itself.
    onTestFinished(wideWindow());
    usePanel.getState().open("gadget", "g-1");
    expect(usePanel.getState().collapsed).toBe(false);

    const view = await renderCreate();
    expect(usePanel.getState().collapsed).toBe(true);
    // The record stays among the tabs: folded, not closed.
    expect(usePanel.getState().tabs).toHaveLength(1);

    view.unmount();
    expect(usePanel.getState().collapsed).toBe(false);
  });

  it("leaves a panel the person had already folded as it was", async () => {
    usePanel.getState().open("gadget", "g-1");
    usePanel.getState().setCollapsed(true);

    const view = await renderCreate();
    view.unmount();
    expect(usePanel.getState().collapsed).toBe(true);
  });

  it("sets the form and its side card in a column that measures its own width", async () => {
    await renderCreate();
    const rail = document.querySelector(".bb-rail");
    expect(rail?.parentElement?.classList.contains("bb-rail-host")).toBe(true);
    expect(screen.getByRole("button", { name: /^Create/ })).toBeTruthy();
  });
});
