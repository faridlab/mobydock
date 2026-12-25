import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrendChart, type TrendPoint } from "./TrendChart";
import {
  areaPath,
  labelledTicks,
  linePath,
  lineUpRuns,
  lonePoints,
  nearestIndex,
  valueScale,
} from "./trend";

afterEach(cleanup);

describe("lineUpRuns", () => {
  const run = (from: number, values: number[]) =>
    values.map((value, i) => {
      const date = `2026-11-${String(from + i).padStart(2, "0")}`;
      return { date, last: date, value };
    });

  it("sets the earlier run under the current one by position", () => {
    const points = lineUpRuns(run(8, [5, 6, 7]), run(1, [1, 2, 3]));
    expect(points.map((p) => [p.value, p.previous])).toEqual([
      [5, 1],
      [6, 2],
      [7, 3],
    ]);
    expect(points[0]).toMatchObject({
      key: "2026-11-08",
      label: "8 Nov",
      title: "8 Nov 2026",
      previousTitle: "1 Nov 2026",
    });
  });

  it("leaves the end of a shorter earlier run empty and drops the end of a longer one", () => {
    expect(lineUpRuns(run(8, [5, 6, 7]), run(1, [1])).map((p) => p.previous)).toEqual([
      1,
      null,
      null,
    ]);
    expect(lineUpRuns(run(8, [5]), run(1, [1, 2, 3]))).toHaveLength(1);
  });

  it("names a point that covers several days by all of them", () => {
    const [point] = lineUpRuns([{ date: "2026-11-02", last: "2026-11-08", value: 9 }], []);
    expect(point.title).toBe("2–8 Nov 2026");
    expect(point.previous).toBeNull();
  });
});

describe("valueScale", () => {
  it("marks round steps from zero up to or just past the largest figure", () => {
    expect(valueScale(1_250_000)).toEqual({
      ticks: [0, 500_000, 1_000_000, 1_500_000],
      top: 1_500_000,
    });
    expect(valueScale(9)).toEqual({ ticks: [0, 2.5, 5, 7.5, 10], top: 10 });
    expect(valueScale(100)).toEqual({ ticks: [0, 25, 50, 75, 100], top: 100 });
  });

  it("still draws an axis when every figure is zero or there are none", () => {
    expect(valueScale(0)).toEqual({ ticks: [0, 1], top: 1 });
    expect(valueScale(Number.NEGATIVE_INFINITY)).toEqual({ ticks: [0, 1], top: 1 });
  });
});

describe("labelledTicks", () => {
  it("names every point when there is room, and always the newest", () => {
    expect([...labelledTicks(4, 600)].sort()).toEqual([0, 1, 2, 3]);
    const thin = labelledTicks(31, 300);
    expect(thin.has(30)).toBe(true);
    // 300px for 30 gaps is 10px a gap: one label every 6 points keeps them 60px apart.
    expect(thin.has(24)).toBe(true);
    expect(thin.has(29)).toBe(false);
  });

  it("names the only point of a run of one", () => {
    expect([...labelledTicks(1, 300)]).toEqual([0]);
    expect(labelledTicks(0, 300).size).toBe(0);
  });
});

describe("linePath and areaPath", () => {
  const x = (i: number) => i * 10;
  const y = (v: number) => 100 - v;

  it("breaks the line at a missing figure instead of drawing a slope across it", () => {
    expect(linePath([1, 2, null, 4, 5], x, y)).toBe("M0,99L10,98M30,96L40,95");
  });

  it("washes each unbroken stretch down to the floor, and leaves a lone figure unwashed", () => {
    expect(areaPath([1, 2, null, 4], x, y, 100)).toBe("M0,100L0,99L10,98L10,100Z");
  });

  it("finds the figures that stand alone, which are drawn as dots", () => {
    expect(lonePoints([1, null, 3, null, null, 6, 7])).toEqual([0, 2]);
    expect(lonePoints([null, 5])).toEqual([1]);
  });
});

describe("nearestIndex", () => {
  it("snaps the pointer to the nearest point and stays inside the run", () => {
    expect(nearestIndex(0, 5, 400)).toBe(0);
    expect(nearestIndex(149, 5, 400)).toBe(1);
    expect(nearestIndex(151, 5, 400)).toBe(2);
    expect(nearestIndex(-40, 5, 400)).toBe(0);
    expect(nearestIndex(999, 5, 400)).toBe(4);
    expect(nearestIndex(10, 1, 400)).toBe(0);
  });
});

describe("TrendChart", () => {
  const points: TrendPoint[] = [
    {
      key: "1",
      label: "1 Nov",
      title: "Sun, 1 Nov",
      value: 100,
      previous: 80,
      previousTitle: "1 Oct",
    },
    {
      key: "2",
      label: "2 Nov",
      title: "Mon, 2 Nov",
      value: 150,
      previous: 90,
      previousTitle: "2 Oct",
    },
    {
      key: "3",
      label: "3 Nov",
      title: "Tue, 3 Nov",
      value: null,
      previous: 120,
      previousTitle: "3 Oct",
    },
  ];
  const fmt = (v: number) => `Rp ${v}`;
  const show = (extra: Partial<Parameters<typeof TrendChart>[0]> = {}) =>
    render(
      <MantineProvider>
        <TrendChart
          points={points}
          label="Revenue this month against last month"
          seriesLabel="This month"
          previousLabel="Last month"
          format={fmt}
          {...extra}
        />
      </MantineProvider>,
    );

  beforeEach(() => {
    // jsdom lays nothing out: give the plot a width so it draws.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 600,
      height: 220,
      top: 0,
      left: 0,
      right: 600,
      bottom: 220,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
  });
  afterEach(() => vi.restoreAllMocks());

  it("names both runs in a legend and writes the newest figure at the end of its line", () => {
    const { container } = show();
    expect(screen.getByText("This month")).toBeTruthy();
    expect(screen.getByText("Last month")).toBeTruthy();
    // The newest figure that is not missing is the second one.
    expect(container.querySelector("text[class*='endLabel']")?.textContent).toBe("Rp 150");
    // One axis: the earlier run is drawn on the same scale, as a second path.
    expect(container.querySelectorAll("path[class*='line']")).toHaveLength(2);
  });

  it("has no legend for a single run", () => {
    show({ previousLabel: undefined });
    expect(screen.queryByText("This month")).toBeNull();
  });

  it("reads each point with the arrow keys, giving both figures and the earlier moment", () => {
    show();
    const plot = screen.getByRole("group", { name: "Revenue this month against last month" });
    act(() => plot.focus());
    fireEvent.keyDown(plot, { key: "Home" });
    let tip = screen.getByRole("status");
    expect(within(tip).getByText("Sun, 1 Nov")).toBeTruthy();
    expect(within(tip).getByText("Rp 100")).toBeTruthy();
    expect(within(tip).getByText("Rp 80")).toBeTruthy();
    expect(within(tip).getByText("Last month · 1 Oct")).toBeTruthy();
    fireEvent.keyDown(plot, { key: "End" });
    tip = screen.getByRole("status");
    // A moment with no figure says so instead of showing zero.
    expect(within(tip).getByText("–")).toBeTruthy();
    expect(within(tip).getByText("Rp 120")).toBeTruthy();
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("turns into a table of every moment, so no figure depends on the picture", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Show as table" }));
    const table = screen.getByRole("table", { name: "Revenue this month against last month" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows[1] as HTMLElement).getByText("Rp 100")).toBeTruthy();
    expect(within(rows[3] as HTMLElement).getByText("–")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show as chart" }));
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("dims the last picture while newer figures load", () => {
    const { container } = show({ stale: true });
    expect(container.querySelector("figure")?.getAttribute("aria-busy")).toBe("true");
  });
});
