import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, configure, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { openPalette } from "@/components/nav/GlobalSearch";
import { buildResources } from "@/crud/buildResources";
import { setResourceLabels } from "@/crud/labels";
import { registerResources } from "@/crud/registry";
import { setLocale } from "@/lib/i18n";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { generatedSources, ticket, ticketFields, ticketNoteFields } from "@/test/fixtures";

// Each test here walks a whole screen through many renders, one wait after another. Beside the rest of the
// suite on a busy machine it can pass the defaults (a second for each wait, five for the test) and fail at
// whichever step happened to be slow. The limits are raised for this file only; a test that is really stuck
// still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * The words on the list and record screens, on the shared ticket fixtures.
 *
 * A resource has one name: a rename in the menu reaches every place the screen names it, not the sidebar alone.
 * The language switch reaches the engine's own words. And the engine's internal phrasing, which once leaked onto
 * these screens, stays off them.
 */

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

const TICKET_ID = "7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const TICKET = { id: TICKET_ID, name: "Printer jam", status: "submitted" };
const NOTE = { id: "n-1", body: "Called the vendor", ticket_id: TICKET_ID };

const pageOf = (data: unknown[]) => ({
  data,
  total: data.length,
  page: 1,
  limit: 25,
  totalPages: 1,
  hasNext: false,
  hasPrev: false,
});
const repositoryOf = (row: { id: string }) => ({
  findAll: vi.fn().mockResolvedValue(pageOf([row])),
  findById: vi.fn().mockResolvedValue(row),
  count: vi.fn().mockResolvedValue(1),
  delete: vi.fn(),
});
const tickets = repositoryOf(TICKET);
const notes = repositoryOf(NOTE);

beforeAll(async () => {
  window.scrollTo = () => {};
  const built = buildResources(
    generatedSources(
      [
        { module: "support", entity: "Ticket", schema: ticketFields, repository: tickets },
        { module: "support", entity: "TicketNote", schema: ticketNoteFields, repository: notes },
      ],
      new Map([["ticket", { lifecycle: ticket.lifecycle, actions: ticket.actions }]]),
    ),
  );
  registerResources(built.resources);
  await Promise.all([import("@/crud/pages/RecordDetailPage")]);
}, 60_000);

beforeEach(() => {
  setMenu({
    apps: [
      {
        id: "support",
        name: "Support",
        sections: [
          {
            label: "Desk",
            items: [
              // The schema calls them tickets; the product calls them requests.
              { key: "ticket", label: "Requests" },
              { key: "ticket-note", label: "Ticket notes" },
            ],
          },
        ],
      },
    ],
  });
});

afterEach(() => cleanup());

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
        <ModalsProvider>
          <RouterProvider router={router} />
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
}

const listShown = () => screen.findAllByText("Printer jam", undefined, { timeout: 10_000 });

/** Everything a person can read or hear on the page: its text and its accessible names. */
function everythingSaid(): string {
  const names = [...document.querySelectorAll("[aria-label],[placeholder],[title]")].map((el) =>
    ["aria-label", "placeholder", "title"].map((a) => el.getAttribute(a) ?? "").join(" "),
  );
  return `${document.body.textContent ?? ""} ${names.join(" ")}`;
}

/** Wording that describes the engine instead of the work, kept off every screen. */
const ENGINE_SPEAK = [
  "Where it is",
  "Hangs off it",
  "Every ",
  "Points to",
  "Where it goes from here",
  " in Support.",
];

describe("one name per screen", () => {
  it("shows a menu rename in the sidebar, palette, title, create button and search box", async () => {
    await renderAt(paths.list("support", "ticket"));
    await listShown();

    const sidebar = screen.getByRole("complementary", { name: "Support" });
    expect(within(sidebar).getByText("Requests")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Requests" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New request" })).toBeTruthy();
    expect(screen.getByPlaceholderText("Search requests…")).toBeTruthy();

    act(() => openPalette());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Requests")).toBeTruthy();

    // The schema's own word no longer names the screen anywhere.
    expect(everythingSaid()).not.toMatch(/\bTickets\b/);
  }, 20_000);

  it("takes a product's name for the screen in the language shown", async () => {
    setResourceLabels("id", {
      ticket: { singular: "Permintaan", plural: "Permintaan", search: "Cari nomor atau judul" },
    });
    setLocale("id");
    await renderAt(paths.list("support", "ticket"));
    await listShown();

    expect(screen.getByRole("heading", { name: "Permintaan" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tambah permintaan" })).toBeTruthy();
    expect(screen.getByPlaceholderText("Cari nomor atau judul")).toBeTruthy();
  });
});

describe("the language switch", () => {
  it("renders the list's own words in Indonesian", async () => {
    setLocale("id");
    await renderAt(paths.list("support", "ticket"));
    await listShown();

    expect(screen.getByRole("tab", { name: /^Semua/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /^Status/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /^Aksi/ })).toBeTruthy();
  });
});

describe("engine words stay off the screens", () => {
  it("keeps them off the list", async () => {
    await renderAt(paths.list("support", "ticket"));
    await listShown();
    // The columns and the first tab are drawn, so their absence below is not vacuous.
    expect(screen.getByRole("columnheader", { name: /^Status/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^All/ })).toBeTruthy();

    const said = everythingSaid();
    for (const phrase of ENGINE_SPEAK) expect(said, phrase).not.toContain(phrase);
  });

  it("keeps them off the record", async () => {
    await renderAt(paths.record("support", "ticket", TICKET_ID));
    // The road and the related records (a tab of their own, with their count) are drawn, so their absence
    // below is not vacuous.
    await screen.findAllByText("Next steps", undefined, { timeout: 10_000 });
    await screen.findByRole("tab", { name: /Ticket notes/ }, { timeout: 10_000 });

    const said = everythingSaid();
    for (const phrase of ENGINE_SPEAK) expect(said, phrase).not.toContain(phrase);
  });
});
