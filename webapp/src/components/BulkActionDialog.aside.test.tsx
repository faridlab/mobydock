import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it } from "vitest";
import { BulkActionDialog } from "@/components/BulkActionDialog";
import type { BulkAction, BulkAsideProps, BulkScope } from "@/crud/types";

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

const scope: BulkScope = { name: "parcel-run", label: { singular: "Parcel", plural: "Parcels" } };

const rows = [
  { id: "a", name: "Alpha", raw: { id: "a" } },
  { id: "b", name: "Beta", raw: { id: "b" } },
];

function open(action: BulkAction) {
  return render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <BulkActionDialog
          descriptor={scope}
          action={action}
          rows={rows}
          onClose={() => {}}
          onDone={() => {}}
        />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("BulkActionDialog aside", () => {
  it("draws the move's own component under the fields, handed the rows it reaches and what is typed", async () => {
    const Room = ({ values, rows: reached }: BulkAsideProps) => {
      // A component, so it may hold its own state and hooks.
      const [unit] = useState("rows");
      return (
        <p data-room>
          {reached.length} {unit}, day {String(values.day ?? "none")}
        </p>
      );
    };
    open({
      id: "go",
      label: "Send out",
      fields: [{ key: "day", label: "Day", kind: "text" }],
      all: async () => undefined,
      aside: Room,
    });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("2 rows, day none")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Day/), { target: { value: "monday" } });
    expect(within(dialog).getByText("2 rows, day monday")).toBeTruthy();
    // It is advice only: the button stays enabled.
    expect(
      (within(dialog).getByRole("button", { name: "Send out" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("draws nothing extra for a move without one", async () => {
    open({ id: "go", label: "Send out", all: async () => undefined });
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("[data-room]")).toBeNull();
  });
});
