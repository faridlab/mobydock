import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ReportTable } from "./ReportTable";

/** A report the service pages: the table shows the one page it was given and asks for the others. */
interface Row {
  name: string;
}
const columns: ColumnDef<Row, unknown>[] = [
  { id: "name", header: "Name", cell: ({ row }) => row.original.name },
];

beforeAll(() => {
  setLocale("en");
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
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const page = (names: string[]) => names.map((name) => ({ name }));

describe("ReportTable with paging", () => {
  it("shows the given page whole, in the service's order, with the total beside it", async () => {
    render(
      <MantineProvider>
        <ReportTable
          rows={page(["Zed", "Amy"])}
          columns={columns}
          paging={{ total: 7, page: 0, pageSize: 2, onPage: vi.fn() }}
        />
      </MantineProvider>,
    );
    const cells = (await screen.findAllByRole("row")).slice(1).map((r) => r.textContent);
    expect(cells).toEqual(["Zed", "Amy"]);
    expect(await screen.findByText("7 total")).toBeTruthy();
  });

  it("asks for the page the person moves to", async () => {
    const onPage = vi.fn();
    render(
      <MantineProvider>
        <ReportTable
          rows={page(["Zed", "Amy"])}
          columns={columns}
          paging={{ total: 7, page: 0, pageSize: 2, onPage }}
        />
      </MantineProvider>,
    );
    await screen.findAllByRole("row");
    fireEvent.click(await screen.findByRole("button", { name: "2" }));
    expect(onPage).toHaveBeenCalledWith(1, 2);
  });
});
