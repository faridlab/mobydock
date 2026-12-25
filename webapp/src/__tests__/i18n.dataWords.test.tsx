import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, configure, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { setLocale } from "@/lib/i18n";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { generatedSources, ticket, ticketFields } from "@/test/fixtures";

// Each test here walks a whole screen through many renders, one wait after another. Beside the rest of the
// suite on a busy machine it can pass the defaults (a second for each wait, five for the test) and fail at
// whichever step happened to be slow. The limits are raised for this file only; a test that is really stuck
// still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * A resource's own words for its fields and values, on the list and the record, in the language shown. Without
 * them a field reads from its name and a value from its stored token, as before.
 */

vi.mock("@/auth/AuthProvider", async () => (await import("@/test/auth")).signedInAs());

const TICKET_ID = "7f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f";
const TICKET = { id: TICKET_ID, name: "Printer jam", status: "submitted" };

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

beforeAll(async () => {
  window.scrollTo = () => {};
  const built = buildResources(
    generatedSources(
      [{ module: "support", entity: "Ticket", schema: ticketFields, repository: tickets }],
      new Map([
        [
          "ticket",
          {
            lifecycle: ticket.lifecycle,
            actions: ticket.actions,
            fieldLabels: { id: { name: "Judul", status: "Keadaan" } },
            valueLabels: { id: { status: { submitted: "Diajukan", draft: "Konsep" } } },
          },
        ],
      ]),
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

describe("data words", () => {
  it("reads headers, cells, tabs and pills in the resource's words in Indonesian", async () => {
    setLocale("id");
    await renderAt(paths.list("support", "ticket"));
    await listShown();

    expect(screen.getByRole("columnheader", { name: /^Keadaan/ })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: /^Status/ })).toBeNull();
    // The row's state and the tab that filters to it say the same word.
    expect(screen.getAllByText("Diajukan").length).toBeGreaterThan(1);
    expect(screen.getByRole("tab", { name: /^Konsep/ })).toBeTruthy();
    // A value the resource gave no word for reads by the general rule.
    expect(screen.getByRole("tab", { name: /^Approved/ })).toBeTruthy();
    expect(everythingSaid()).not.toMatch(/\bSubmitted\b/);
  });

  it("keeps the schema's reading where a language has no words", async () => {
    await renderAt(paths.list("support", "ticket"));
    await listShown();

    expect(screen.getByRole("columnheader", { name: /^Status/ })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: /^Keadaan/ })).toBeNull();
  });

  it("reads the record's labels and its state in the resource's words", async () => {
    setLocale("id");
    await renderAt(paths.record("support", "ticket", TICKET_ID));
    await screen.findAllByText("Printer jam", undefined, { timeout: 10_000 });

    const said = everythingSaid();
    expect(said).toContain("Judul");
    expect(said).toContain("Diajukan");
    expect(within(document.body).queryAllByText("Submitted")).toHaveLength(0);
  });
});
