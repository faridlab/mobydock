import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor } from "../types";

/**
 * Import: a chosen file is read and checked by the service before anything is written; the check says how many rows
 * are ready and which are skipped and why; importing sends the same rows, with the update option.
 */
const api = vi.hoisted(() => ({
  importTemplate: vi.fn(),
  checkImport: vi.fn(),
  applyImport: vi.fn(),
}));
vi.mock("./importApi", () => api);

const { ImportDialog } = await import("./ImportDialog");

const descriptor = {
  name: "category",
  label: { singular: "Category", plural: "Categories" },
} as unknown as AnyResourceDescriptor;

function show() {
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <ImportDialog descriptor={descriptor} opened onClose={() => undefined} />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("importing a spreadsheet", () => {
  it("checks the file's rows, says what it would skip, then imports the ready ones", async () => {
    api.checkImport.mockResolvedValue({
      total: 3,
      ready: 2,
      create: 2,
      update: 0,
      skipped: [{ row: 3, message: "nama kosong" }],
    });
    api.applyImport.mockResolvedValue({ total: 3, ready: 2, create: 2, update: 0, skipped: [] });
    show();

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["Nama\nBor\n \nLas\n"], "kategori.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText(/2 rows ready to import, 1 rows skipped/)).toBeTruthy();
    expect(screen.getByText(/Row 3: nama kosong\./)).toBeTruthy();
    const rows = api.checkImport.mock.calls[0][1];
    expect(rows[0]).toEqual({ Nama: "Bor" });
    expect(api.checkImport.mock.calls[0][2]).toBe(false);

    // Updating existing names asks the check again.
    fireEvent.click(screen.getByLabelText(/Update categories whose name already exists/));
    await waitFor(() => expect(api.checkImport).toHaveBeenCalledTimes(2));
    expect(api.checkImport.mock.calls[1][2]).toBe(true);

    fireEvent.click(await screen.findByRole("button", { name: "Import 2 categories" }));
    await waitFor(() => expect(api.applyImport).toHaveBeenCalledWith(descriptor, rows, true));
  });

  it("says when the file has no data rows, and imports nothing", async () => {
    show();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["Nama\n"], "kosong.csv")] } });
    expect(await screen.findByText("The file has no data rows.")).toBeTruthy();
    expect(api.checkImport).not.toHaveBeenCalled();
  });
});
