import { MantineProvider } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ReportCard } from "@/features/home/Overview";
import { setLocale } from "@/lib/i18n";
import { currentPeriod, type PeriodSelection } from "@/lib/period";
import { ReportExport } from "./ReportExport";
import { ReportFrame } from "./ReportFrame";
import { ReportTable } from "./ReportTable";
import { ReportTiles } from "./ReportTiles";
import { reportSpans } from "./reportPeriod";

/**
 * A full report page as a product composes it from the shared parts: the frame with its period control, the
 * headline figures with their change, a sortable table and an export, all on one made-up report of widgets.
 */
const TODAY = "2026-11-27";

beforeAll(() => setLocale("en"));
afterEach(cleanup);

interface Row {
  name: string;
  sold: number;
}
const rows: Row[] = [
  { name: "Blue widget", sold: 3 },
  { name: "Red widget", sold: 12 },
  { name: "Green widget", sold: 7 },
];
const columns: ColumnDef<Row, unknown>[] = [
  { id: "name", header: "Widget", accessorKey: "name" },
  { id: "sold", header: "Sold", accessorKey: "sold", meta: { numeric: true } },
];

function Page({ custom = false }: { custom?: boolean }) {
  const selection: PeriodSelection = custom
    ? { period: "custom", anchor: null, range: ["2026-11-10", null] }
    : currentPeriod("month");
  const spans = reportSpans(selection, TODAY);
  return (
    <MantineProvider>
      <ReportFrame
        title="Widget report"
        selection={selection}
        onSelection={() => {}}
        today={TODAY}
        spans={spans}
        actions={
          <ReportExport
            choices={[{ key: "w", label: "Widgets" }]}
            start={async () => "1"}
            status={async () => ({ state: "done" })}
            save={async () => {}}
          />
        }
      >
        <ReportTiles
          against="the month before"
          tiles={[
            { key: "sold", label: "Sold", value: "22", current: 22, previous: 11 },
            { key: "avg", label: "Average", value: "-", current: 0, previous: null },
          ]}
        />
        <ReportCard title="Widgets sold" state={{ data: rows }}>
          {(d) => (
            <ReportTable
              rows={d}
              columns={columns}
              sort={[{ id: "sold", desc: true }]}
              label="Widgets table"
              getRowId={(r) => r.name}
            />
          )}
        </ReportCard>
      </ReportFrame>
    </MantineProvider>
  );
}

describe("a report page", () => {
  it("names the days it covers under the title and puts the period control and the export in a bar below it", () => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: "Widget report" })).toBeTruthy();
    expect(screen.getAllByText("1–27 Nov 2026").length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: "Month" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("draws each figure with its change against the period before, and no chip where there is nothing to compare", () => {
    render(<Page />);
    const sold = screen.getByRole("region", { name: "Sold" });
    expect(within(sold).getByText("22")).toBeTruthy();
    expect(within(sold).getByText("↑ 100% vs the month before")).toBeTruthy();
    const avg = screen.getByRole("region", { name: "Average" });
    expect(within(avg).queryByText(/vs the month before/)).toBeNull();
  });

  it("tells a figure its length, so that a long amount is drawn smaller than its card", () => {
    render(<Page />);
    const figure = screen.getByText("22", { selector: "span" });
    expect(figure.style.getPropertyValue("--figure-chars")).toBe("2");
  });

  it("opens the table in the order asked for and re-sorts on a header", async () => {
    render(<Page />);
    // The table engine is fetched on demand: the rows arrive a moment after the card.
    await screen.findByRole("region", { name: "Widgets table" });
    await screen.findByText("Red widget");
    const order = () =>
      within(screen.getByRole("region", { name: "Widgets table" }))
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.textContent);
    expect(order()[0]).toContain("Red widget");
    expect(order()[2]).toContain("Blue widget");
    fireEvent.click(screen.getByText("Widget"));
    expect(order()[0]).toContain("Blue widget");
  });

  it("asks for the missing end of a custom range instead of drawing a report", () => {
    render(<Page custom />);
    expect(screen.getByText("Pick both ends of the range to see the report.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Sold" })).toBeNull();
  });
});

describe("the export control", () => {
  it("saves the file once the service has made it", async () => {
    const save = vi.fn(async () => {});
    render(
      <MantineProvider>
        <ReportExport
          choices={[
            { key: "a", label: "Sales" },
            { key: "b", label: "Products" },
          ]}
          start={async () => "file-9"}
          status={async () => ({ state: "done" })}
          save={save}
        />
      </MantineProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Products" }));
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith("file-9", "b"));
  });
});
