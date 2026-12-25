/**
 * The arithmetic behind `TrendChart`, kept apart from the drawing so it can be tested on its own: where the value
 * axis stops and which round values it marks, which ticks along the time axis have room for their words, the
 * lines through a series that has gaps, and which point the pointer is nearest.
 * It also lines two runs of days up point by point for the chart (`lineUpRuns`).
 */

import dayjs from "dayjs";
import { type Bucket, spanLabel } from "@/lib/period";
import type { TrendPoint } from "./TrendChart";

/** The value axis: the round values it marks, from zero, and the top it is drawn to (the last of them). */
export interface ValueScale {
  ticks: number[];
  top: number;
}

/** A round step near `raw`: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice =
    fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/**
 * The value axis for figures up to `max`: about `count` round steps from zero, the top at or just above `max`.
 * Figures that are all zero (or none) still get an axis, from 0 to 1, so an empty period draws a flat line on
 * the floor instead of nothing. Negative figures are read as zero: a trend of amounts starts at zero.
 */
export function valueScale(max: number, count = 4): ValueScale {
  if (!Number.isFinite(max) || max <= 0) return { ticks: [0, 1], top: 1 };
  const step = niceStep(max / count);
  const steps = Math.max(1, Math.ceil(max / step - 1e-9));
  const ticks = Array.from({ length: steps + 1 }, (_, i) => Number((i * step).toPrecision(12)));
  return { ticks, top: ticks[ticks.length - 1] ?? 1 };
}

/**
 * Which of `count` points along `width` pixels carry their tick label: every n-th one, counted back from the
 * last so the newest is always named, spaced at least `minGap` pixels apart.
 */
export function labelledTicks(count: number, width: number, minGap = 56): Set<number> {
  const shown = new Set<number>();
  if (count <= 0) return shown;
  if (count === 1 || width <= 0) {
    shown.add(count - 1);
    return shown;
  }
  const gap = width / (count - 1);
  const every = Math.max(1, Math.ceil(minGap / gap));
  for (let i = count - 1; i >= 0; i -= every) shown.add(i);
  return shown;
}

/**
 * The SVG path through a series, one `M … L …` run per stretch of figures: a missing figure (null) breaks the
 * line, so a gap is never drawn as a slope. A lone figure between two gaps is a run of one point, which the
 * chart marks with a dot.
 */
export function linePath(
  values: readonly (number | null | undefined)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let open = false;
  values.forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(v)) {
      open = false;
      return;
    }
    path += `${open ? "L" : "M"}${round(x(i))},${round(y(v))}`;
    open = true;
  });
  return path;
}

/** The unbroken stretches of a series, as runs of indexes: a missing figure ends one. */
function runsOf(values: readonly (number | null | undefined)[]): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  values.forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(v)) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push(i);
  });
  if (run.length) runs.push(run);
  return runs;
}

/**
 * The cubic segments of a smooth curve through points (monotone: it never rises above or dips below the figures
 * on either side of it, so a run of zeros stays on the floor and a peak is drawn at its own height).
 */
function monotoneSegments(points: readonly [number, number][]): string {
  const n = points.length;
  if (n < 2) return "";
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as [number, number];
    const [x1, y1] = points[i + 1] as [number, number];
    dx.push(x1 - x0);
    slope.push(x1 === x0 ? 0 : (y1 - y0) / (x1 - x0));
  }
  const tangent: number[] = [slope[0] as number];
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1] as number;
    const b = slope[i] as number;
    tangent.push(
      a * b <= 0
        ? 0
        : (3 * ((dx[i - 1] as number) + (dx[i] as number))) /
            ((2 * (dx[i] as number) + (dx[i - 1] as number)) / a +
              ((dx[i] as number) + 2 * (dx[i - 1] as number)) / b),
    );
  }
  tangent.push(slope[n - 2] as number);
  let path = "";
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as [number, number];
    const [x1, y1] = points[i + 1] as [number, number];
    const h = (dx[i] as number) / 3;
    path += `C${round(x0 + h)},${round(y0 + h * (tangent[i] as number))} ${round(x1 - h)},${round(
      y1 - h * (tangent[i + 1] as number),
    )} ${round(x1)},${round(y1)}`;
  }
  return path;
}

/** `linePath` drawn as a smooth curve through the figures (`TrendChart curve="smooth"`); gaps still break it. */
export function smoothPath(
  values: readonly (number | null | undefined)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  return runsOf(values)
    .map((run) => {
      const pts = run.map((i) => [x(i), y(values[i] as number)] as [number, number]);
      const [first] = pts as [[number, number]];
      return `M${round(first[0])},${round(first[1])}${monotoneSegments(pts)}`;
    })
    .join("");
}

/** `areaPath` under the smooth curve: the same curve, closed down to `floor` at both ends of each stretch. */
export function smoothAreaPath(
  values: readonly (number | null | undefined)[],
  x: (index: number) => number,
  y: (value: number) => number,
  floor: number,
): string {
  return runsOf(values)
    .filter((run) => run.length > 1)
    .map((run) => {
      const pts = run.map((i) => [x(i), y(values[i] as number)] as [number, number]);
      const first = pts[0] as [number, number];
      const last = pts[pts.length - 1] as [number, number];
      return `M${round(first[0])},${round(floor)}L${round(first[0])},${round(first[1])}${monotoneSegments(
        pts,
      )}L${round(last[0])},${round(floor)}Z`;
    })
    .join("");
}

/**
 * The wash under a series down to `floor`: one closed shape per unbroken stretch, so a gap leaves no wash
 * either.
 */
export function areaPath(
  values: readonly (number | null | undefined)[],
  x: (index: number) => number,
  y: (value: number) => number,
  floor: number,
): string {
  let path = "";
  let run: number[] = [];
  const close = () => {
    if (run.length > 1) {
      const first = run[0] as number;
      const last = run[run.length - 1] as number;
      path += `M${round(x(first))},${round(floor)}`;
      for (const i of run) path += `L${round(x(i))},${round(y(values[i] as number))}`;
      path += `L${round(x(last))},${round(floor)}Z`;
    }
    run = [];
  };
  values.forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(v)) close();
    else run.push(i);
  });
  close();
  return path;
}

/** The indexes of figures that stand alone between gaps (or at an end beside one): drawn as a dot, not a line. */
export function lonePoints(values: readonly (number | null | undefined)[]): number[] {
  const has = (i: number) => {
    const v = values[i];
    return v !== null && v !== undefined && Number.isFinite(v);
  };
  const out: number[] = [];
  values.forEach((_, i) => {
    if (has(i) && !has(i - 1) && !has(i + 1)) out.push(i);
  });
  return out;
}

/** The point nearest the pointer at `offset` pixels from the plot's left edge, of `count` spread over `width`. */
export function nearestIndex(offset: number, count: number, width: number): number {
  if (count <= 1 || width <= 0) return 0;
  const step = width / (count - 1);
  return Math.min(count - 1, Math.max(0, Math.round(offset / step)));
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Two runs of days, each summed into points (`bucketDays`), as the points of a `TrendChart`: the earlier run sits
 * under the current one by position, so the third point of one is read against the third of the other. A run that
 * is longer than the current one is not drawn past it; one that is shorter leaves its end empty (null), which
 * breaks the line there. A point is ticked by its first day and named in full by the days it covers.
 */
export function lineUpRuns(current: readonly Bucket[], previous: readonly Bucket[]): TrendPoint[] {
  return current.map((b, i) => {
    const before = previous[i];
    return {
      key: b.date,
      label: dayjs(b.date).format("D MMM"),
      title: spanLabel(b.date, b.last),
      value: b.value,
      previous: before ? before.value : null,
      previousTitle: before ? spanLabel(before.date, before.last) : undefined,
    };
  });
}
