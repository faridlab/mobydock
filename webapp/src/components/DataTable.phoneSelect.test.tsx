import { MantineProvider } from "@mantine/core";
import type { ColumnDef, RowSelectionState } from "@tanstack/react-table";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "./DataTable";
import { LONG_PRESS_MS } from "./datatable/longPress";

/**
 * Selecting rows on a phone: the flat rows have no tick column, so resting a finger on one for half a second
 * starts selection mode (a tick on each row, a tap toggles) and gives a light haptic tick. Widths are mocked:
 * jsdom lays nothing out.
 */

type Row = { id: string; name: string; state: string };
const rows: Row[] = [
  { id: "r-1", name: "Anvil", state: "Active" },
  { id: "r-2", name: "Bellows", state: "Paused" },
  { id: "r-3", name: "Chisel", state: "Active" },
];
const columns: ColumnDef<Row, unknown>[] = [
  {
    id: "name",
    header: "Gadget",
    accessorFn: (r) => r.name,
    meta: { keep: true, role: "title" },
    cell: ({ row }) => <span>{row.original.name}</span>,
  },
  {
    id: "state",
    header: "Status",
    accessorFn: (r) => r.state,
    meta: { role: "status" },
    cell: ({ row }) => <span>{row.original.state}</span>,
  },
  {
    id: "__next",
    header: "",
    meta: { keep: true },
    cell: () => <button type="button">Pause</button>,
  },
  {
    id: "__actions",
    header: "",
    meta: { keep: true },
    cell: () => <button type="button">⋮</button>,
  },
];

let room = 0;
const realRect = HTMLElement.prototype.getBoundingClientRect;
const vibrate = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  room = 400;
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: room, height: 20, top: 0, left: 0, right: room, bottom: 20, x: 0, y: 0 }) as DOMRect;
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  vibrate.mockReset();
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const opened: string[] = [];
const modes: boolean[] = [];

/** The screen's part: it holds the selection and whether selection mode is on. */
function Harness({
  selectable = true,
  startMode = false,
  startSelected = false,
}: {
  selectable?: boolean;
  startMode?: boolean;
  /** A row already selected (from the wide table's tick column, before the window narrowed). */
  startSelected?: boolean;
}) {
  const [selection, setSelection] = useState<RowSelectionState>(
    startSelected ? { "r-2": true } : {},
  );
  const [mode, setMode] = useState(startMode);
  return (
    <MantineProvider>
      <DataTable<Row>
        data={rows}
        columns={columns}
        totalRows={rows.length}
        pagination={{ pageIndex: 0, pageSize: 10 }}
        onPaginationChange={() => {}}
        sorting={[]}
        onSortingChange={() => {}}
        getRowId={(r) => r.id}
        withOptionsMenu={false}
        fit
        onRowClick={(r) => opened.push(r.id)}
        enableRowSelection={selectable}
        rowSelection={selection}
        onRowSelectionChange={setSelection}
        selectMode={mode}
        onSelectModeChange={(on) => {
          modes.push(on);
          setMode(on);
        }}
      />
    </MantineProvider>
  );
}

const phoneRows = () => [...document.querySelectorAll<HTMLElement>("[data-phone-row]")];
const touch = { pointerType: "touch", clientX: 10, clientY: 10 };

/** A finger resting on a row for `ms`, then lifting, as the browser reports it (pointer events, then the click). */
function press(row: HTMLElement, ms: number, init: Record<string, unknown> = touch) {
  fireEvent.pointerDown(row, init);
  act(() => {
    vi.advanceTimersByTime(ms);
  });
  fireEvent.pointerUp(row, init);
  fireEvent.click(row);
}

describe("selecting rows on a phone", () => {
  beforeEach(() => {
    opened.length = 0;
    modes.length = 0;
  });

  it("draws no ticks until selection starts, and a tap opens the row", () => {
    render(<Harness />);
    expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(0);
    press(phoneRows()[0], 80);
    expect(opened).toEqual(["r-1"]);
  });

  it("enters selection mode on a long press: that row ticked, every row drawn with a tick, a light haptic", () => {
    render(<Harness />);
    press(phoneRows()[1], LONG_PRESS_MS + 20);
    expect(modes).toEqual([true]);
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(3);
    const ticked = phoneRows().map((r) => r.hasAttribute("data-selected"));
    expect(ticked).toEqual([false, true, false]);
    // The press that started it is not also a tap: the row did not open.
    expect(opened).toEqual([]);
  });

  it("toggles a row on a tap while selecting, instead of opening it", () => {
    render(<Harness />);
    press(phoneRows()[1], LONG_PRESS_MS + 20);
    press(phoneRows()[0], 60);
    expect(phoneRows().map((r) => r.hasAttribute("data-selected"))).toEqual([true, true, false]);
    press(phoneRows()[1], 60);
    expect(phoneRows().map((r) => r.hasAttribute("data-selected"))).toEqual([true, false, false]);
    expect(opened).toEqual([]);
    expect(phoneRows()[0].getAttribute("aria-pressed")).toBe("true");
  });

  it("also toggles from the tick itself, which is a labelled checkbox", () => {
    render(<Harness startMode />);
    const ticks = screen.getAllByRole("checkbox", { name: "Select row" });
    expect(ticks).toHaveLength(3);
    fireEvent.click(ticks[2]);
    expect(phoneRows()[2].hasAttribute("data-selected")).toBe(true);
  });

  it("puts the row's own menu and next move away while selecting, so a tap cannot run one by mistake", () => {
    render(<Harness />);
    expect(screen.getAllByText("Pause")).toHaveLength(3);
    press(phoneRows()[0], LONG_PRESS_MS + 20);
    expect(screen.queryByText("Pause")).toBeNull();
    expect(screen.queryByText("⋮")).toBeNull();
  });

  it("starts nothing when the finger lifts early, or drifts (a scroll), or is a mouse", () => {
    render(<Harness />);
    press(phoneRows()[0], LONG_PRESS_MS - 100);
    expect(modes).toEqual([]);

    const row = phoneRows()[1];
    fireEvent.pointerDown(row, touch);
    fireEvent.pointerMove(row, { ...touch, clientY: 60 });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    fireEvent.pointerUp(row, touch);
    expect(modes).toEqual([]);

    press(phoneRows()[2], LONG_PRESS_MS + 50, { pointerType: "mouse", clientX: 5, clientY: 5 });
    expect(modes).toEqual([]);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("does not start on a control inside the row (its menu, its next move)", () => {
    render(<Harness />);
    const next = screen.getAllByText("Pause")[0];
    fireEvent.pointerDown(next, touch);
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    expect(modes).toEqual([]);
  });

  it("keeps the ticks showing while rows stay selected, even if the screen says the mode is off", () => {
    render(<Harness startSelected />);
    expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(3);
    // And a tap toggles rather than opens.
    press(phoneRows()[0], 60);
    expect(opened).toEqual([]);
    expect(phoneRows().map((r) => r.hasAttribute("data-selected"))).toEqual([true, true, false]);
  });

  it("selects nothing in a list that cannot select, however long the press", () => {
    render(<Harness selectable={false} />);
    press(phoneRows()[0], LONG_PRESS_MS + 50);
    expect(modes).toEqual([]);
    expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(0);
  });

  it("leaves a wide table to its tick column: no phone ticks, no long press", () => {
    room = 900;
    render(<Harness startMode />);
    expect(document.querySelector("[data-phone-row]")).toBeNull();
    expect(document.querySelectorAll(".bb-phone-tick")).toHaveLength(0);
  });
});
