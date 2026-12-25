import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RecordActions } from "@/components/RecordActions";
import { bulkActionsOf } from "@/crud/bulkActions";
import type { AnyResourceDescriptor, RecordAction } from "@/crud/types";
import { setLocale } from "@/lib/i18n";
import { ticket } from "@/test/fixtures";

/** The verb calls made. */
const calls: Record<string, unknown>[] = [];
vi.mock("@/crud/verbCall", () => ({
  useVerbCall: () => ({
    mutateAsync: async (call: Record<string, unknown>) => {
      calls.push(call);
      return null;
    },
    error: null,
  }),
}));

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(document, "fonts", {
    value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
    configurable: true,
  });
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  cleanup();
  setLocale("en");
});

const wrap = ({ children }: { children: React.ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MantineProvider>
);

/** A move that cannot be undone: the ticket's title must be typed, and a reason given. */
const purge: RecordAction = {
  id: "purge",
  label: "Purge",
  role: "danger",
  reason: "required",
  bulk: true,
  confirmPhrase: (row) => String(row.title ?? ""),
  verb: { path: () => "api/v1/tickets/t1/purge", body: (_r, i) => ({ reason: i.reason }) },
};

const descriptor = {
  ...ticket,
  label: { singular: "Ticket", plural: "Tickets" },
  actions: [purge],
} as unknown as AnyResourceDescriptor;

async function openDialog(row: Record<string, unknown> = { id: "t1", title: "Printer jam" }) {
  render(<RecordActions descriptor={descriptor} row={row} />, { wrapper: wrap });
  fireEvent.click(screen.getByRole("button", { name: "Purge" }));
  return screen.findByRole("dialog");
}

const submit = (dialog: HTMLElement) =>
  within(dialog).getAllByRole("button", { name: "Purge" }).at(-1) as HTMLElement;
const isOff = (b: HTMLElement) => b.hasAttribute("disabled") || b.dataset.disabled === "true";
const type = (dialog: HTMLElement, name: RegExp, value: string) =>
  fireEvent.change(within(dialog).getByRole("textbox", { name }), { target: { value } });

describe("a record action's confirm phrase", () => {
  it("holds the run until the phrase is typed, ignoring case and outer spaces, and never sends it", async () => {
    const dialog = await openDialog();
    type(dialog, /Reason/, "Asked by the owner");
    expect(isOff(submit(dialog))).toBe(true);

    type(dialog, /Type "Printer jam" to confirm/, "Printer ja");
    expect(isOff(submit(dialog))).toBe(true);

    type(dialog, /Type "Printer jam" to confirm/, "  printer JAM ");
    expect(isOff(submit(dialog))).toBe(false);

    fireEvent.click(submit(dialog));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ body: { reason: "Asked by the owner" } });
    expect(JSON.stringify(calls[0])).not.toContain("printer JAM");
  });

  it("still waits for the required reason once the phrase matches", async () => {
    const dialog = await openDialog();
    type(dialog, /Type "Printer jam" to confirm/, "Printer jam");
    expect(isOff(submit(dialog))).toBe(true);
  });

  it("asks nothing when the record gives no phrase", async () => {
    const dialog = await openDialog({ id: "t1" });
    expect(within(dialog).queryByRole("textbox", { name: /to confirm/ })).toBeNull();
  });

  it("asks in Indonesian", async () => {
    setLocale("id");
    const dialog = await openDialog();
    expect(
      within(dialog).getByRole("textbox", { name: /Ketik "Printer jam" untuk konfirmasi/ }),
    ).toBeTruthy();
  });

  it("is never offered from the selection bar", () => {
    expect(bulkActionsOf(descriptor).map((a) => a.id)).not.toContain("purge");
  });
});
