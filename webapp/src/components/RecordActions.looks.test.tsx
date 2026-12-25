import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { RecordActions } from "@/components/RecordActions";
import { useToasts } from "@/components/toastStore";
import { setActionLook } from "@/crud/actionLook";
import { setListLook } from "@/crud/listLook";
import type { AnyResourceDescriptor, RecordAction } from "@/crud/types";

/**
 * The looks a product can give a record's moves: the plain dialog (the question first, with a round mark), a list
 * row whose forward move is filled, and the record drawer's header and footer slots.
 */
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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  setActionLook({});
  setListLook({});
  calls.length = 0;
});

const wrap = ({ children }: { children: ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MantineProvider>
);

const Mark = () => <svg data-testid="mark" />;

const ACTIONS: RecordAction[] = [
  {
    id: "accept",
    label: "Accept",
    role: "forward",
    verb: { path: () => "api/v1/orders/o1/accept" },
    title: (row) => `Accept order ${String(row.code)}?`,
    icon: Mark,
    confirm: "It moves to packing.",
    done: "Accepted. On to packing.",
  },
  { id: "chat", label: "Chat buyer", to: () => "/chat", place: "footer" },
  { id: "print", label: "Print", run: async () => {}, place: "header", icon: Mark },
  { id: "void", label: "Void", role: "danger", verb: { path: () => "api/v1/orders/o1/void" } },
  { id: "view", label: "View", inList: true, place: "list", run: async () => {} },
];

const descriptor = {
  name: "order",
  label: { singular: "Order", plural: "Orders" },
  actions: ACTIONS,
} as unknown as AnyResourceDescriptor;
const row = { id: "o1", code: "INV-7" };

describe("the plain dialog look", () => {
  it("asks the row's question beside a round mark, says what it does, and runs from its button", async () => {
    setActionLook({ dialog: "plain" });
    render(<RecordActions descriptor={descriptor} row={row} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Accept order INV-7?" })).toBeTruthy();
    expect(within(dialog).getByText("It moves to packing.")).toBeTruthy();
    expect(within(dialog).getByTestId("mark")).toBeTruthy();
    // The brief look's "What it does" box is not drawn.
    expect(within(dialog).queryByText(/what it does/i)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    // It closes, and the outcome is a toast at the foot of the screen, not a line in the gone dialog.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(useToasts.getState().toasts.map((t) => t.text)).toContain("Accepted. On to packing.");
  });

  it("keeps the brief look by default: the move's name heads the dialog", async () => {
    render(<RecordActions descriptor={descriptor} row={row} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Accept" })).toBeTruthy();
    expect(within(dialog).queryByRole("heading", { name: "Accept order INV-7?" })).toBeNull();
  });
});

describe("a list row's next move", () => {
  it("is an outline button by default, and filled for a forward move when the list look leads", () => {
    const { unmount } = render(<RecordActions descriptor={descriptor} row={row} compact />, {
      wrapper: wrap,
    });
    expect(screen.getByRole("button", { name: "Accept" }).getAttribute("data-variant")).toBe(
      "default",
    );
    unmount();
    setListLook({ nextMove: "lead" });
    render(<RecordActions descriptor={descriptor} row={row} compact />, { wrapper: wrap });
    expect(screen.getByRole("button", { name: "Accept" }).getAttribute("data-variant")).toBe(
      "filled",
    );
  });

  it("is filled when the resource asks for it, whatever the product's list look is", async () => {
    const asks = { ...descriptor, nextMove: "lead" } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={asks} row={row} compact />, { wrapper: wrap });
    const next = screen.getByRole("button", { name: "Accept" });
    expect(next.getAttribute("data-variant")).toBe("filled");
    // Only the look changes: it still asks the move's own question before running it.
    fireEvent.click(next);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("It moves to packing.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("stays an outline button for a resource that does not ask, beside one that does", () => {
    const asks = { ...descriptor, nextMove: "lead" } as unknown as AnyResourceDescriptor;
    const { container } = render(
      <>
        <div data-testid="asks">
          <RecordActions descriptor={asks} row={row} compact />
        </div>
        <div data-testid="plain">
          <RecordActions descriptor={descriptor} row={row} compact />
        </div>
      </>,
      { wrapper: wrap },
    );
    const variantIn = (id: string) =>
      within(container.querySelector(`[data-testid="${id}"]`) as HTMLElement)
        .getByRole("button", { name: "Accept" })
        .getAttribute("data-variant");
    expect(variantIn("asks")).toBe("filled");
    expect(variantIn("plain")).toBe("default");
  });

  it("lets a resource keep the outline button when the product's list look leads", () => {
    setListLook({ nextMove: "lead" });
    const keeps = { ...descriptor, nextMove: "outline" } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={keeps} row={row} compact />, { wrapper: wrap });
    expect(screen.getByRole("button", { name: "Accept" }).getAttribute("data-variant")).toBe(
      "default",
    );
  });

  it("offers a list-only move on the row, and not on the record", () => {
    const viewOnly = { ...descriptor, actions: [ACTIONS[4]] } as AnyResourceDescriptor;
    const { unmount } = render(<RecordActions descriptor={viewOnly} row={row} compact />, {
      wrapper: wrap,
    });
    expect(screen.getByRole("button", { name: "View" })).toBeTruthy();
    unmount();
    render(<RecordActions descriptor={viewOnly} row={row} />, { wrapper: wrap });
    expect(screen.queryByRole("button", { name: "View" })).toBeNull();
  });
});

describe("a record drawer's slots", () => {
  it("puts the placed moves in the footer first and the lead last, filled", () => {
    render(<RecordActions descriptor={descriptor} row={row} slot="footer" />, { wrapper: wrap });
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual(["Chat buyer", "Accept"]);
    expect(screen.getByRole("button", { name: "Accept" }).getAttribute("data-variant")).toBe(
      "filled",
    );
  });

  it("draws header moves as icon buttons, with every other move behind ⋯", async () => {
    render(<RecordActions descriptor={descriptor} row={row} slot="header" />, { wrapper: wrap });
    expect(screen.getByRole("button", { name: "Print" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const items = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(items).toEqual(["Void"]);
  });
});
