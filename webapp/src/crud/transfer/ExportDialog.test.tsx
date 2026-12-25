import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { AnyResourceDescriptor } from "../types";

/** Export: the rows the chosen scope names, read a page at a time through the list's wire, written as one file. */
const sheet = vi.hoisted(() => ({ writeSheet: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/sheet", async (original) => ({
  ...(await original<typeof import("@/lib/sheet")>()),
  writeSheet: sheet.writeSheet,
}));

const { ExportDialog } = await import("./ExportDialog");

const schema = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  meta: z.record(z.unknown()),
});
const findAll = vi.fn();
const descriptor = {
  name: "brand",
  label: { singular: "Brand", plural: "Brands" },
  schema: { entity: schema },
  repository: () => ({ findAll }),
} as unknown as AnyResourceDescriptor;

function show(selectedIds: string[] = []) {
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ExportDialog
          descriptor={descriptor}
          opened
          onClose={() => undefined}
          search="bo"
          filters={[{ field: "active", op: "eq", value: "true" }]}
          filteredTotal={2}
          selectedIds={selectedIds}
        />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("exporting a list", () => {
  it("writes the rows the search and filters show, as CSV, with plain cells", async () => {
    findAll.mockImplementation(async (query: { limit: number }) =>
      query.limit === 1
        ? { data: [], total: 9 }
        : {
            data: [
              { id: "1", name: "Bosch", active: true, meta: {} },
              { id: "2", name: "Bolt", active: false, meta: {} },
            ],
            total: 2,
          },
    );
    show();
    expect(await screen.findByText("9 brands")).toBeTruthy();

    fireEvent.click(screen.getByText("Matching the search and filters"));
    fireEvent.click(screen.getByText("CSV (.csv)"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(sheet.writeSheet).toHaveBeenCalled());
    const [, format, headers, rows] = sheet.writeSheet.mock.calls[0];
    expect(format).toBe("csv");
    expect(headers).toEqual(["Name", "Active"]);
    expect(rows).toEqual([
      ["Bosch", "Yes"],
      ["Bolt", "No"],
    ]);
    const [query, wire] = findAll.mock.calls.at(-1) as [
      Record<string, unknown>,
      Record<string, string>,
    ];
    expect(query.search).toBe("bo");
    expect(wire["active[eq]"]).toBe("true");
  });

  it("offers only the selected rows once some are ticked", async () => {
    findAll.mockResolvedValue({ data: [], total: 9 });
    show(["1", "2", "3"]);
    expect(await screen.findByText("3 brands")).toBeTruthy();
  });
});
