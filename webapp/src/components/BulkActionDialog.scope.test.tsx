import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BulkActionDialog } from "@/components/BulkActionDialog";
import type { BulkAction, BulkScope } from "@/crud/types";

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

// A screen that is no resource: a name and how its records are called, nothing else.
const scope: BulkScope = { name: "parcel-run", label: { singular: "Parcel", plural: "Parcels" } };

const rows = [
  { id: "a", name: "Alpha", raw: { id: "a" } },
  { id: "b", name: "Beta", raw: { id: "b" } },
  { id: "c", name: "Gamma", raw: { id: "c" } },
];

describe("BulkActionDialog on a list that is no resource", () => {
  it("runs one call for all the rows and names each row the service refused", async () => {
    const all = vi.fn(async () => ({ failed: [{ id: "b", said: "Already on its way" }] }));
    const move: BulkAction = { id: "go", label: "Send out", all };
    const onDone = vi.fn();
    render(
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <BulkActionDialog
            descriptor={scope}
            action={move}
            rows={rows}
            onClose={() => {}}
            onDone={onDone}
          />
        </QueryClientProvider>
      </MantineProvider>,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Parcels/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Send out" }));
    await waitFor(() =>
      expect(onDone).toHaveBeenCalledWith({
        done: 2,
        skipped: 0,
        failed: [{ id: "b", said: "Already on its way" }],
      }),
    );
    expect(all).toHaveBeenCalledOnce();
    expect(within(dialog).getByText(/Already on its way/)).toBeTruthy();
    expect(within(dialog).getByText("Beta")).toBeTruthy();
  });
});
