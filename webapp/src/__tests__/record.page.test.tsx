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
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { CURRENCY } from "@/lib/config";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";
import { generatedSources } from "@/test/fixtures";

// Each test here walks a whole screen through many renders, one wait after another. Beside the rest of the
// suite on a busy machine it can pass the defaults (a second for each wait, five for the test) and fail at
// whichever step happened to be slow. The limits are raised for this file only; a test that is really stuck
// still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/**
 * The record page says each fact once and draws only what it has: no empty card, no tile of letters for a
 * thing, a verbs-only record that still lists its fields, and no move the record's state does not allow.
 * On neutral fixture entities; only their repositories are replaced.
 */

/** A payout moves requested → approved → paid, only through its verbs. */
const payoutFields = z.object({
  id: z.string(),
  number: z.string(),
  amount: z.number(),
  payee: z.string(),
  status: z.enum(["requested", "approved", "paid", "rejected"]),
  note: z.string().nullable().optional(),
  bank_ref: z.string().nullable().optional(),
  version: z.number(),
});
/** A badge is named and has a state, nothing else: everything it has is said in its header. */
const badgeFields = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["on", "off"]),
});
/** A voucher is open or used; how it reads when open depends on its channel, not on its status alone. */
const voucherFields = z.object({
  id: z.string(),
  code: z.string(),
  channel: z.string(),
  status: z.enum(["open", "used"]),
});
/** A member is a person, pictured by an avatar with their initials. */
const memberFields = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
});

/** A receipt says which payout it settles and the currency it was paid in, and is never edited by hand. */
const receiptFields = z.object({
  id: z.string(),
  number: z.string(),
  payout_id: z.string().uuid(),
  currency: z.string(),
  channel: z.string(),
});

const PAYOUT = {
  id: "p-1",
  number: "PO/2026/0001",
  amount: 60000,
  payee: "Rina Lestari",
  status: "requested",
  note: "Paid out on Friday",
  bank_ref: null,
  version: 1,
};
/** A tab a resource draws itself reads the record it sits on. */
function BadgeLog({ row }: { row: Record<string, unknown> }) {
  return <p>Log of {String(row.name)}</p>;
}

const BADGE = { id: "b-1", name: "Early bird", status: "on" };
const VOUCHER = { id: "v-1", code: "VC-1", channel: "counter", status: "open" };
const MEMBER = { id: "m-1", name: "Budi Santoso", email: "budi@example.test" };
const PAYOUT_UUID = "6f1c1f0e-6b43-4c41-9f55-0d7a2f7f7a01";
// The first receipt is paid in the app's own currency; the second in another one.
const OTHER_CURRENCY = CURRENCY === "EUR" ? "JPY" : "EUR";
const RECEIPT = {
  id: "r-1",
  number: "RC/2026/0001",
  payout_id: PAYOUT_UUID,
  currency: CURRENCY,
  channel: "Bank transfer",
};
const RECEIPT_EUR = { ...RECEIPT, id: "r-2", number: "RC/2026/0002", currency: OTHER_CURRENCY };

const repoOf = (row: Record<string, unknown>) => ({
  findAll: vi.fn(async () => ({
    data: [row],
    total: 1,
    page: 1,
    limit: 25,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  })),
  findById: vi.fn(async () => ({ ...row })),
  count: vi.fn(async () => 1),
});

beforeAll(async () => {
  window.scrollTo = () => {};
  const sources = generatedSources(
    [
      { module: "fixture_pay", entity: "Payout", schema: payoutFields, repository: repoOf(PAYOUT) },
      { module: "fixture_pay", entity: "Badge", schema: badgeFields, repository: repoOf(BADGE) },
      { module: "fixture_pay", entity: "Member", schema: memberFields, repository: repoOf(MEMBER) },
      {
        module: "fixture_pay",
        entity: "Voucher",
        schema: voucherFields,
        repository: repoOf(VOUCHER),
      },
      {
        module: "fixture_pay",
        entity: "Receipt",
        schema: receiptFields,
        repository: {
          ...repoOf(RECEIPT),
          findById: vi.fn(async (id: string) => ({
            ...(id === RECEIPT_EUR.id ? RECEIPT_EUR : RECEIPT),
          })),
        },
      },
    ],
    new Map<string, Record<string, unknown>>([
      [
        "payout",
        {
          writes: "verbs-only",
          listSchema: payoutFields.pick({ number: true, amount: true, payee: true, status: true }),
          identity: { title: (r: Record<string, unknown>) => String(r.number ?? "") },
          lifecycle: {
            field: "status",
            states: ["requested", "approved", "paid"],
            terminal: ["paid", "rejected"],
            sequence: true,
          },
          actions: [
            { id: "approve", label: "Approve", role: "forward", from: ["requested"] },
            { id: "reject", label: "Reject", role: "danger", from: ["requested"] },
            { id: "settle", label: "Mark paid", role: "forward", from: ["approved"] },
          ],
        },
      ],
      [
        "badge",
        {
          writes: "verbs-only",
          listSchema: badgeFields.pick({ name: true, status: true }),
          lifecycle: { field: "status", states: ["on", "off"] },
          recordTabs: [{ id: "log", label: "Switch log", component: BadgeLog }],
          actions: [
            { id: "switch-off", label: "Switch off", from: ["on"] },
            { id: "switch-on", label: "Switch on", role: "forward", from: ["off"] },
          ],
        },
      ],
      // A person's record keeps no trail worth reading: `history: false` takes the tab away.
      ["member", { identity: { avatar: true }, history: false }],
      [
        "voucher",
        {
          listSchema: voucherFields.pick({ code: true, channel: true, status: true }),
          identity: {
            title: (r: Record<string, unknown>) => String(r.code ?? ""),
            statusWord: (r: Record<string, unknown>) =>
              r.channel === "counter" && r.status === "open" ? "Awaiting the counter" : undefined,
          },
        },
      ],
      [
        "receipt",
        {
          writes: "verbs-only",
          listSchema: receiptFields.pick({ number: true, channel: true }),
          identity: { title: (r: Record<string, unknown>) => String(r.number ?? "") },
        },
      ],
    ]),
  );
  // A verbs-only resource's update contract carries nothing but its id, as a generated one does.
  for (const entity of ["Payout", "Badge", "Receipt"]) {
    const file = sources.schemas[`/src/generated/fixture_pay/domain/entity/${entity}.schema.ts`];
    (file as Record<string, unknown>)[`update${entity}Schema`] = z.object({ id: z.string() });
  }
  registerResources(buildResources(sources).resources);
  setMenu({
    apps: [
      {
        id: "pay",
        name: "Payouts",
        sections: [
          {
            label: "Payouts",
            items: [
              { key: "payout", label: "Payouts" },
              { key: "badge", label: "Badges" },
              { key: "member", label: "Members" },
              { key: "voucher", label: "Vouchers" },
              { key: "receipt", label: "Receipts" },
            ],
          },
        ],
      },
    ],
  });
  await import("@/crud/pages/RecordDetailPage");
}, 60_000);

afterEach(() => cleanup());

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function open(resource: string, id: string, title: string) {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.record("pay", resource, id)] }),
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
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title), {
    timeout: 5000,
  });
}

const header = () => screen.getByRole("heading", { level: 1 }).closest("header") as HTMLElement;
const details = () => document.querySelector("form");

describe("a record whose status words depend on more than the status", () => {
  it("reads the resource's own word in the band, not the value label", async () => {
    await open("voucher", VOUCHER.id, VOUCHER.code);
    expect(within(header()).getByText("Awaiting the counter")).toBeTruthy();
    expect(within(header()).queryByText("Open")).toBeNull();
  });
});

describe("a record with a tab its resource draws", () => {
  it("lists the tab in the bar and draws the resource's component with the record when it is opened", async () => {
    await open("badge", "b-1", "Early bird");
    expect(screen.queryByText("Log of Early bird")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Switch log" }));
    expect(screen.getByText("Log of Early bird")).toBeTruthy();
  });

  it("offers no such tab on a record whose resource draws none", async () => {
    await open("payout", "p-1", "PO/2026/0001");
    expect(screen.queryByRole("tab", { name: "Switch log" })).toBeNull();
  });
});

describe("a verbs-only record", () => {
  it("still lists its fields, read-only, in Details", async () => {
    await open("payout", PAYOUT.id, PAYOUT.number);
    const form = details();
    expect(form).not.toBeNull();
    expect(within(form as HTMLElement).getByText("Paid out on Friday")).toBeTruthy();
    expect(within(form as HTMLElement).getByText("Note")).toBeTruthy();
  });

  it("says each fact once: the header's and the band's are not listed again", async () => {
    await open("payout", PAYOUT.id, PAYOUT.number);
    const form = details() as HTMLElement;
    // The band under the name carries the payee; Details does not repeat it, nor the title or the status.
    expect(within(header()).getByText("Rina Lestari")).toBeTruthy();
    expect(within(form).queryByText("Rina Lestari")).toBeNull();
    expect(within(form).queryByText(PAYOUT.number)).toBeNull();
    expect(within(form).queryByText("Status")).toBeNull();
    // An empty value nobody can fill in here is not a row of dashes, and the version counter is plumbing.
    expect(within(form).queryByText("Bank ref")).toBeNull();
    expect(within(form).queryByText("Version")).toBeNull();
    // The id is never printed, whole or in part.
    expect(screen.queryByText(/p-1/)).toBeNull();
  });

  it("offers only the moves its state allows, one of them filled", async () => {
    await open("payout", PAYOUT.id, PAYOUT.number);
    const bar = header();
    expect(within(bar).getByRole("button", { name: "Approve" }).getAttribute("data-variant")).toBe(
      "filled",
    );
    expect(within(bar).getByRole("button", { name: "Reject" }).getAttribute("data-variant")).toBe(
      "default",
    );
    // Opens once the payout is approved: the road says so; the bar draws no greyed button for it.
    expect(within(bar).queryByRole("button", { name: "Mark paid" })).toBeNull();
  });
});

describe("a record with nothing left to list", () => {
  it("draws no Details card and no empty context rail", async () => {
    await open("badge", BADGE.id, BADGE.name);
    expect(details()).toBeNull();
    expect(screen.queryByText("Details")).toBeNull();
    const rail = document.querySelector("aside.bb-record-context") as HTMLElement;
    await waitFor(() => expect(rail.childElementCount).toBe(0));
    // Nothing filled it, so it is not drawn.
    await waitFor(() => expect(rail.style.display).toBe("none"));
  });

  it("draws no road for states that are conditions, not a sequence", async () => {
    await open("badge", BADGE.id, BADGE.name);
    expect(screen.queryByRole("region", { name: "Next steps" })).toBeNull();
    // Its one move that can run is there; the one for the other state is not.
    expect(within(header()).getByRole("button", { name: "Switch off" })).toBeTruthy();
    expect(within(header()).queryByRole("button", { name: "Switch on" })).toBeNull();
  });
});

describe("the header's tile", () => {
  it("is left out for a thing with no picture: never a tile of letters", async () => {
    await open("payout", PAYOUT.id, PAYOUT.number);
    expect(header().querySelector("[data-band-tile]")).toBeNull();
    expect(within(header()).queryByText("PO")).toBeNull();
  });

  it("is a person's avatar with their initials", async () => {
    await open("member", MEMBER.id, MEMBER.name);
    const tile = header().querySelector("[data-band-tile]") as HTMLElement;
    expect(tile).not.toBeNull();
    expect(tile.textContent).toBe("BS");
  });
});

describe("the context beside a record", () => {
  it("does not say again what Details already lists, and hides the app's own currency", async () => {
    await open("receipt", RECEIPT.id, RECEIPT.number);
    const form = details() as HTMLElement;
    // The payout it settles is a read-only row of Details, so "Linked to" does not repeat it.
    await waitFor(() => expect(within(form).getByText("Payout")).toBeTruthy());
    expect(screen.queryByText("Linked to")).toBeNull();
    // A store paid in one currency gains nothing from "Currency: USD" on every record.
    expect(within(header()).getByText("Bank transfer")).toBeTruthy();
    expect(within(form).queryByText("Currency")).toBeNull();
    expect(within(form).queryByText(CURRENCY)).toBeNull();
  });

  it("still says a currency that is not the app's own", async () => {
    await open("receipt", RECEIPT_EUR.id, RECEIPT_EUR.number);
    const form = details() as HTMLElement;
    expect(within(form).getByText("Currency")).toBeTruthy();
    expect(within(form).getByText(OTHER_CURRENCY)).toBeTruthy();
  });
});

describe("the record's History tab", () => {
  it("is there by default, beside Overview", async () => {
    await open("payout", PAYOUT.id, PAYOUT.number);
    expect(screen.getByRole("tab", { name: "Overview" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "History" })).toBeTruthy();
  });

  it("is left out for a resource that says history: false", async () => {
    await open("member", MEMBER.id, MEMBER.name);
    expect(screen.getByRole("tab", { name: "Overview" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "History" })).toBeNull();
  });
});
