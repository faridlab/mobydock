import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { BulkActionDialog } from "@/components/BulkActionDialog";
import { RecordActions } from "@/components/RecordActions";
import type { AnyResourceDescriptor, BulkAction, RecordAction } from "@/crud/types";
import { setLocale } from "@/lib/i18n";
import { ticket } from "@/test/fixtures";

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

afterEach(() => {
  cleanup();
  setLocale("en");
});

const wrap = ({ children }: { children: React.ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MantineProvider>
);

/** A move that asks for a note, which the schema requires, and caps at twenty characters. */
const refuse: RecordAction = {
  id: "refuse",
  label: "Refuse",
  role: "danger",
  from: ["submitted"],
  verb: { path: () => "api/v1/tickets/t1/refuse" },
  schema: z.object({ note: z.string().min(1).max(20) }),
};

const labelled = { ...ticket, label: { singular: "Ticket", plural: "Tickets" } };
const descriptor = { ...labelled, actions: [refuse] } as unknown as AnyResourceDescriptor;

async function openDialog() {
  render(<RecordActions descriptor={descriptor} row={{ id: "t1", status: "submitted" }} />, {
    wrapper: wrap,
  });
  fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
  return screen.findByRole("dialog");
}

const submit = (dialog: HTMLElement) =>
  within(dialog).getAllByRole("button", { name: "Refuse" }).at(-1) as HTMLElement;
const isOff = (b: HTMLElement) => b.hasAttribute("disabled") || b.dataset.disabled === "true";

describe("a record action's required field", () => {
  it("says nothing when the dialog opens, and holds the submit off", async () => {
    const dialog = await openDialog();
    expect(within(dialog).queryByText(/required/i)).toBeNull();
    expect(within(dialog).queryByText(/wajib/i)).toBeNull();
    expect(isOff(submit(dialog))).toBe(true);
  });

  it("says Required once the field was left empty", async () => {
    const dialog = await openDialog();
    const note = within(dialog).getByRole("textbox", { name: /Note/ });
    fireEvent.focus(note);
    fireEvent.blur(note);
    expect(await within(dialog).findByText("Required")).toBeTruthy();
    expect(isOff(submit(dialog))).toBe(true);
  });

  it("says it in the language of the screen", async () => {
    setLocale("id");
    const dialog = await openDialog();
    const note = within(dialog).getByRole("textbox", { name: /Note/ });
    fireEvent.blur(note);
    expect(await within(dialog).findByText("Wajib diisi")).toBeTruthy();
    expect(within(dialog).queryByText("Required")).toBeNull();
  });

  it("goes once something is typed, comes back when it is cleared, and words a too-long answer too", async () => {
    setLocale("id");
    const dialog = await openDialog();
    const note = within(dialog).getByRole("textbox", { name: /Note/ });
    fireEvent.change(note, { target: { value: "wrong desk" } });
    expect(within(dialog).queryByText("Wajib diisi")).toBeNull();
    expect(isOff(submit(dialog))).toBe(false);
    fireEvent.change(note, { target: { value: "" } });
    expect(await within(dialog).findByText("Wajib diisi")).toBeTruthy();
    fireEvent.change(note, { target: { value: "x".repeat(21) } });
    expect(await within(dialog).findByText("Kolom ini maksimal 20 karakter")).toBeTruthy();
    expect(isOff(submit(dialog))).toBe(true);
  });

  it("keeps the words a schema gave its own rule", async () => {
    const own: RecordAction = {
      ...refuse,
      schema: z.object({ note: z.string().min(3, "Say a little more") }),
    };
    render(
      <RecordActions
        descriptor={{ ...labelled, actions: [own] } as unknown as AnyResourceDescriptor}
        row={{ id: "t1", status: "submitted" }}
      />,
      { wrapper: wrap },
    );
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText("Say a little more")).toBeNull();
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Note/ }), {
      target: { value: "ab" },
    });
    expect(await within(dialog).findByText("Say a little more")).toBeTruthy();
  });
});

describe("a selection move's required field", () => {
  const move: BulkAction = {
    id: "refuse-all",
    label: "Refuse all",
    run: async () => {},
    schema: z.object({ note: z.string().min(1) }),
  };
  const rows = [{ id: "a", name: "Alpha", raw: { id: "a" } }];
  const open = () => {
    render(
      <BulkActionDialog
        descriptor={labelled as unknown as AnyResourceDescriptor}
        action={move}
        rows={rows}
        onClose={() => {}}
        onDone={() => {}}
      />,
      { wrapper: wrap },
    );
    return screen.findByRole("dialog");
  };

  it("says nothing on open, and Wajib diisi after the field was left empty", async () => {
    setLocale("id");
    const dialog = await open();
    expect(within(dialog).queryByText(/wajib/i)).toBeNull();
    expect(within(dialog).queryByText("Required")).toBeNull();
    fireEvent.blur(within(dialog).getByRole("textbox", { name: /Note/ }));
    expect(await within(dialog).findByText("Wajib diisi")).toBeTruthy();
  });
});
