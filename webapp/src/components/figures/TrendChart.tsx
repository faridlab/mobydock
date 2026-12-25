import { IconChartLine, IconTable } from "@tabler/icons-react";
import { type KeyboardEvent, type PointerEvent, useId, useState } from "react";
import { useT } from "@/lib/i18n";
import { useWidth } from "../save/useWidth";
import {
  areaPath,
  labelledTicks,
  linePath,
  lonePoints,
  nearestIndex,
  smoothAreaPath,
  smoothPath,
  valueScale,
} from "./trend";
import s from "./trendChart.module.css";

/** One moment of a trend: the figure then and, for a comparison, the figure at the same place in the period before. */
export interface TrendPoint {
  key: string;
  /** The short tick under the point ("13 Nov", "09:00"). */
  label: string;
  /** The moment in full, for the tooltip and the table ("Thu, 13 Nov 2026"); absent, `label`. */
  title?: string;
  /** The figure; null when there is none for this moment (a gap in the line). */
  value: number | null;
  /** The figure at the same place in the period before; null when that period had no such moment. */
  previous?: number | null;
  /** That earlier moment in full ("Mon, 13 Oct 2026"), said beside its figure. */
  previousTitle?: string;
}

const TOP = 12;
const BOTTOM = 26;
/** Roughly how wide one character of an axis label is at `TICK_FONT`, to leave the axis enough room. */
const CHAR = 6.6;

/**
 * A figure over time against the same span before it ("this month" beside "last month"), on one value axis:
 * the current run in the accent with a light wash under it, the earlier run in grey for context. Made for the
 * trend card of an overview or a home page, where the reader asks "how is it going, and is it better than
 * before?".
 *
 * - **One axis.** Both runs are the same measure, so they share one scale from zero. Two measures (revenue and
 *   orders) are two charts, or a switch between them, never a second axis.
 * - **Reading it.** A hairline follows the pointer to the nearest moment and a tooltip gives both figures there;
 *   with the keyboard, the plot takes focus and ←/→ (Home/End) move along it. The newest figure is written at the
 *   end of its line.
 * - **Without the picture.** A button beside the legend turns the chart into a table of every moment, so no
 *   figure depends on hovering or on telling the colours apart.
 * - **Reloading.** `stale` dims the last picture while new figures load, so the card keeps its shape.
 *
 * Gaps (null) break a line instead of being drawn as a slope. Leave `previousLabel` out for a single run: there
 * is then no legend, as the card's title already names what is drawn.
 */
export function TrendChart({
  points,
  label,
  seriesLabel,
  previousLabel,
  format,
  formatTick = format,
  height = 220,
  stale = false,
  curve = "linear",
  previousLine = "solid",
}: {
  points: readonly TrendPoint[];
  /** What the chart shows, for assistive technology ("Revenue this month against last month"). */
  label: string;
  /** The current run's name ("This month"). */
  seriesLabel: string;
  /** The earlier run's name ("Last month"); absent, there is no comparison. */
  previousLabel?: string;
  /** A figure in full, for the tooltip and the table ("Rp 1.250.000"). */
  format: (value: number) => string;
  /** A figure on the value axis and at the line's end, short ("1,2 jt"); absent, `format`. */
  formatTick?: (value: number) => string;
  /** The plot's height in pixels, axes included. */
  height?: number;
  /** True while newer figures load: the picture stays, dimmed. */
  stale?: boolean;
  /**
   * `linear` (the default) joins the figures with straight lines; `smooth` draws a curve through them that never
   * overshoots a figure, so a quiet day stays on the floor.
   */
  curve?: "linear" | "smooth";
  /** How the earlier run is drawn: `solid` (the default) or `dashed`, in the legend and the tooltip too. */
  previousLine?: "solid" | "dashed";
}) {
  const t = useT();
  const id = useId();
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const width = useWidth(element);
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const compare = previousLabel !== undefined;
  const trace = curve === "smooth" ? smoothPath : linePath;
  const wash = curve === "smooth" ? smoothAreaPath : areaPath;

  const current = points.map((p) => p.value);
  const earlier = points.map((p) => (compare ? (p.previous ?? null) : null));
  const max = Math.max(0, ...current.map((v) => v ?? 0), ...earlier.map((v) => v ?? 0));
  const scale = valueScale(max);
  const tickTexts = scale.ticks.map((v) => formatTick(v));
  const lastIndex = lastFigure(current);
  const endText = lastIndex === null ? "" : formatTick(current[lastIndex] as number);

  const left = Math.max(...tickTexts.map((x) => x.length)) * CHAR + 10;
  const right = Math.max(12, endText.length * CHAR + 14);
  const plotWidth = Math.max(0, width - left - right);
  const plotHeight = Math.max(0, height - TOP - BOTTOM);
  const n = points.length;
  const x = (i: number) => left + (n <= 1 ? plotWidth / 2 : (i / (n - 1)) * plotWidth);
  const y = (v: number) => TOP + plotHeight - (Math.max(0, v) / scale.top) * plotHeight;
  const floor = TOP + plotHeight;
  const ticks = labelledTicks(n, plotWidth);

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    if (!element || n === 0) return;
    const box = element.getBoundingClientRect();
    setActive(nearestIndex(event.clientX - box.left - left, n, plotWidth));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const at = active ?? lastIndex ?? n - 1;
    const next =
      event.key === "ArrowRight"
        ? Math.min(n - 1, at + 1)
        : event.key === "ArrowLeft"
          ? Math.max(0, at - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? n - 1
              : undefined;
    if (event.key === "Escape") {
      setActive(null);
      return;
    }
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
  };

  const point = active === null ? undefined : points[active];
  const tipOnLeft = active !== null && x(active) > width / 2;

  return (
    <figure
      className={s.trend}
      data-stale={stale || undefined}
      data-previous={previousLine === "dashed" ? "dashed" : undefined}
      aria-busy={stale || undefined}
    >
      <div className={s.head}>
        {compare ? (
          <ul className={s.legend}>
            <li>
              <i className={s.key} data-series="current" aria-hidden />
              {seriesLabel}
            </li>
            <li>
              <i className={s.key} data-series="previous" aria-hidden />
              {previousLabel}
            </li>
          </ul>
        ) : (
          <span />
        )}
        <button
          type="button"
          className={s.toggle}
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? (
            <IconChartLine size={14} stroke={1.8} aria-hidden />
          ) : (
            <IconTable size={14} stroke={1.8} aria-hidden />
          )}
          {asTable ? t("inputs.trend.showChart") : t("inputs.trend.showTable")}
        </button>
      </div>

      {asTable ? (
        <div className={s.tableWrap}>
          <table className={s.table} aria-label={label}>
            <thead>
              <tr>
                <th scope="col">{t("inputs.trend.when")}</th>
                <th scope="col">{seriesLabel}</th>
                {compare ? <th scope="col">{previousLabel}</th> : null}
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.key}>
                  <th scope="row">{p.title ?? p.label}</th>
                  <td>{p.value === null ? "–" : format(p.value)}</td>
                  {compare ? (
                    <td>
                      {p.previous === null || p.previous === undefined ? "–" : format(p.previous)}
                      {p.previousTitle ? (
                        <span className={s.tableWhen}>{p.previousTitle}</span>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a plot read with the keyboard, not a set of form fields
        <div
          ref={setElement}
          className={s.plot}
          style={{ height }}
          role="group"
          aria-label={label}
          aria-describedby={`${id}-hint`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the plot is read point by point with the arrow keys
          tabIndex={0}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
        >
          <span id={`${id}-hint`} className={s.hint}>
            {t("inputs.trend.keys")}
          </span>
          {width > 0 ? (
            <svg width={width} height={height} aria-hidden className={s.svg}>
              {scale.ticks.map((v, i) => (
                <g key={v}>
                  <line className={s.grid} x1={left} x2={left + plotWidth} y1={y(v)} y2={y(v)} />
                  <text className={s.tick} x={left - 8} y={y(v)} textAnchor="end" dy="0.32em">
                    {tickTexts[i]}
                  </text>
                </g>
              ))}
              {points.map((p, i) =>
                ticks.has(i) ? (
                  <text
                    key={p.key}
                    className={s.tick}
                    x={x(i)}
                    y={height - 8}
                    textAnchor={
                      n > 1 && i === 0 ? "start" : n > 1 && i === n - 1 ? "end" : "middle"
                    }
                  >
                    {p.label}
                  </text>
                ) : null,
              )}
              {active !== null ? (
                <line className={s.cross} x1={x(active)} x2={x(active)} y1={TOP} y2={floor} />
              ) : null}
              {compare ? (
                <>
                  <path className={s.line} data-series="previous" d={trace(earlier, x, y)} />
                  {lonePoints(earlier).map((i) => (
                    <circle
                      key={`p${i}`}
                      className={s.dot}
                      data-series="previous"
                      cx={x(i)}
                      cy={y(earlier[i] as number)}
                      r={4}
                    />
                  ))}
                </>
              ) : null}
              <path className={s.area} d={wash(current, x, y, floor)} />
              <path className={s.line} data-series="current" d={trace(current, x, y)} />
              {lonePoints(current).map((i) => (
                <circle
                  key={`c${i}`}
                  className={s.dot}
                  data-series="current"
                  cx={x(i)}
                  cy={y(current[i] as number)}
                  r={4}
                />
              ))}
              {lastIndex !== null ? (
                <>
                  <circle
                    className={s.dot}
                    data-series="current"
                    cx={x(lastIndex)}
                    cy={y(current[lastIndex] as number)}
                    r={4}
                  />
                  <text
                    className={s.endLabel}
                    x={x(lastIndex) + 8}
                    y={y(current[lastIndex] as number)}
                    dy="0.32em"
                  >
                    {endText}
                  </text>
                </>
              ) : null}
              {active !== null && point ? (
                <>
                  {compare && point.previous !== null && point.previous !== undefined ? (
                    <circle
                      className={s.dot}
                      data-series="previous"
                      cx={x(active)}
                      cy={y(point.previous)}
                      r={4}
                    />
                  ) : null}
                  {point.value !== null ? (
                    <circle
                      className={s.dot}
                      data-series="current"
                      cx={x(active)}
                      cy={y(point.value)}
                      r={4}
                    />
                  ) : null}
                </>
              ) : null}
            </svg>
          ) : null}
          {point && active !== null ? (
            <div
              className={s.tip}
              data-side={tipOnLeft ? "left" : "right"}
              style={
                tipOnLeft
                  ? { right: width - x(active) + 12, top: TOP }
                  : { left: x(active) + 12, top: TOP }
              }
              role="status"
            >
              <span className={s.tipWhen}>{point.title ?? point.label}</span>
              <span className={s.tipRow}>
                <i className={s.key} data-series="current" aria-hidden />
                <strong>{point.value === null ? "–" : format(point.value)}</strong>
                {compare ? <span className={s.tipName}>{seriesLabel}</span> : null}
              </span>
              {compare ? (
                <span className={s.tipRow}>
                  <i className={s.key} data-series="previous" aria-hidden />
                  <strong>
                    {point.previous === null || point.previous === undefined
                      ? "–"
                      : format(point.previous)}
                  </strong>
                  <span className={s.tipName}>
                    {point.previousTitle
                      ? `${previousLabel} · ${point.previousTitle}`
                      : previousLabel}
                  </span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </figure>
  );
}

/** The index of the newest figure that is not missing, or null when every one is. */
function lastFigure(values: readonly (number | null)[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) return i;
  }
  return null;
}
