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
import { generatedSources } from "@/test/fixtures";

// Each test here walks a whole list screen through many renders, one wait after another: alone a test takes
// up to half a second, but beside the rest of the suite on a busy machine it can pass the defaults (a second
// for each wait, five for the test) and fail at whichever step happened to be slow. The limits are raised
// for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

/**
 * A list whose records are made and changed in a dialog (`formIn: "dialog"`), end to end on a neutral fixture:
 * "New …" and a row both open the dialog over the list, and the address never leaves the list.
 */
const phraseFields = z.object({
  id: z.string(),
  title: z.string().min(1),
  phrase: z.string().min(1),
});
const rows = [{ id: "ph-1", title: "Thanks", phrase: "Thank you for your order." }];
const pageOf = (data: unknown[]) => ({
  data,
  total: data.length,
  page: 1,
  limit: 25,
  totalPages: 1,
  hasNext: false,
  hasPrev: false,
});
const repository = { findAll: vi.fn(), findById: vi.fn(), count: vi.fn(), create: vi.fn() };
const service = { patch: vi.fn(), aggregate: vi.fn() };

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
  window.scrollTo = () => {};
  const built = buildResources(
    generatedSources(
      [{ module: "fixture_desk", entity: "Phrase", schema: phraseFields, repository, service }],
      new Map([["phrase", { formIn: "dialog" }]]),
    ),
  );
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "desk",
        name: "Desk",
        sections: [{ label: "Desk", items: [{ key: "phrase", label: "Phrases" }] }],
      },
    ],
  });
});

beforeEach(() => {
  repository.findAll.mockReset().mockResolvedValue(pageOf(rows));
  repository.count.mockReset().mockResolvedValue(rows.length);
  repository.findById.mockReset().mockResolvedValue(rows[0]);
});

afterEach(() => cleanup());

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

describe("a list whose form opens in a dialog", () => {
  it("opens a new record's dialog from 'New …', staying on the list", async () => {
    const router = await renderAt(paths.list("desk", "phrase"));
    await waitFor(() => expect(screen.getAllByText("Thanks").length).toBeGreaterThan(0), {
      timeout: 5000,
    });
    fireEvent.click(screen.getByRole("button", { name: /^New phrase$/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/New phrase/i)).toBeTruthy();
    expect(router.state.location.pathname).toBe(paths.list("desk", "phrase"));
  });

  it("opens a row's own dialog to change it", async () => {
    await renderAt(paths.list("desk", "phrase"));
    const cell = await waitFor(() => screen.getAllByText("Thanks")[0], { timeout: 5000 });
    fireEvent.click(cell);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Edit phrase/i)).toBeTruthy();
    await waitFor(() => expect(repository.findById).toHaveBeenCalledWith("ph-1"));
  });
});
