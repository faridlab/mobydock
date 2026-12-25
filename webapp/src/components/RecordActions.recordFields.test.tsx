import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { RecordActions } from "@/components/RecordActions";
import type { AnyResourceDescriptor, RecordAction } from "@/crud/types";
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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

const wrap = ({ children }: { children: React.ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MantineProvider>
);

type Row = { id: string; status: string; lines: { id: string; name: string }[] };

/** A move whose form has one field per line of the record, read off it when the dialog opens. */
const returnLines: RecordAction<Row> = {
  id: "return",
  label: "Return",
  verb: { path: () => "api/v1/tickets/t1/return" },
  fields: (row) =>
    row.lines.map((l) => ({
      key: `qty_${l.id}`,
      label: `How many ${l.name}`,
      kind: "number" as const,
    })),
};

describe("a record action whose form is read off the record", () => {
  it("asks one field per line of this record", async () => {
    const descriptor = {
      ...ticket,
      label: { singular: "Ticket", plural: "Tickets" },
      actions: [returnLines],
    } as unknown as AnyResourceDescriptor;
    const row = {
      id: "t1",
      status: "submitted",
      lines: [
        { id: "a", name: "pliers" },
        { id: "b", name: "drill" },
      ],
    };
    render(<RecordActions descriptor={descriptor} row={row} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Return" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/How many pliers/)).toBeTruthy();
    expect(within(dialog).getByLabelText(/How many drill/)).toBeTruthy();
  });
});
