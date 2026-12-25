import { IconArrowUpRight } from "@tabler/icons-react";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { useT } from "@/lib/i18n";
import s from "./figures.module.css";

/**
 * Figures that each carry a picture of what they are made of — the month as
 * day dots, a balance as used, pending and left, the last payslips as columns —
 * rather than a bare number in a card. One figure opens the screen that works
 * it. Shared by every surface that leads with figures, Staff and self-service.
 */

type FigIcon = ComponentType<{ size?: number | string; stroke?: number }>;

export function FigureGrid({
  children,
  cols = 2,
  label,
}: {
  children: ReactNode;
  /** Columns on a wide screen; narrower screens fold to two, then one. */
  cols?: number;
  label: string;
}) {
  return (
    <section className={s.figs} aria-label={label} style={{ "--cols": cols } as CSSProperties}>
      {children}
    </section>
  );
}

export function Figure({
  icon: Mark,
  label,
  value,
  unit,
  aside,
  onOpen,
  children,
}: {
  icon: FigIcon;
  label: string;
  value: ReactNode;
  unit?: string;
  aside?: ReactNode;
  onOpen?: () => void;
  /** The picture: a DayDots, a SplitBar, Columns, or a note. */
  children?: ReactNode;
}) {
  const inner = (
    <>
      <span className={s.figHead}>
        <span className={s.figLabel}>
          <Mark size={15} stroke={1.7} />
          {label}
        </span>
        {onOpen ? <IconArrowUpRight size={15} className={s.figGo} /> : null}
      </span>
      <span className={s.figRow}>
        <span className={s.figValue}>
          {value}
          {unit ? <span className={s.figUnit}>{unit}</span> : null}
        </span>
        {aside ? <span className={s.figAside}>{aside}</span> : null}
      </span>
      <span className={s.figPicture}>{children}</span>
    </>
  );
  return onOpen ? (
    <button type="button" className={s.fig} onClick={onOpen}>
      {inner}
    </button>
  ) : (
    <div className={s.fig}>{inner}</div>
  );
}

/** A line of quiet text under or in place of a picture. */
export function FigureNote({ children }: { children: ReactNode }) {
  return <span className={s.figNote}>{children}</span>;
}

export type DayState = "present" | "leave" | "missing" | "flagged" | "off" | "future" | "none";

/** Days as dots: on the clock, on leave, blank, flagged, a day off, still to come. */
export function DayDots({
  days,
  label,
}: {
  days: readonly { key: string; state: DayState; title?: string }[];
  label: string;
}) {
  return (
    <span className={s.dots} role="img" aria-label={label}>
      {days.map((d) => (
        <i key={d.key} data-state={d.state} title={d.title} />
      ))}
    </span>
  );
}

/** A whole in parts, each a share of `total` (the rest stays empty). */
export function SplitBar({
  parts,
  total,
  label,
}: {
  parts: readonly {
    key: string;
    value: number;
    tone?: "warn" | "accent" | "good" | "bad" | "purple" | "orange";
  }[];
  total: number;
  label: string;
}) {
  const pct = (v: number) => `${total > 0 ? Math.max(0, (v / total) * 100) : 0}%`;
  return (
    <span className={s.split} role="img" aria-label={label}>
      {parts.map((p) =>
        p.value > 0 ? <i key={p.key} data-tone={p.tone} style={{ width: pct(p.value) }} /> : null,
      )}
    </span>
  );
}

/** A run of values as columns, oldest to newest, the newest in ink. */
export function Columns({
  items,
  label,
}: {
  items: readonly { key: string; value: number; tick: string; title?: string }[];
  label: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <span className={s.cols} role="img" aria-label={label}>
      {items.map((it, i) => (
        <span key={it.key} className={s.col}>
          <i
            data-last={i === items.length - 1 || undefined}
            style={{ height: `${Math.max((it.value / max) * 100, 6)}%` }}
            title={it.title}
          />
          <small>{it.tick}</small>
        </span>
      ))}
    </span>
  );
}

/**
 * A few named amounts, largest first, each with a bar on one scale. `stacked` puts each name on its own line
 * above its bar, for names too long to share a line with it (product names).
 */
export function RankBars({
  items,
  label,
  stacked = false,
}: {
  items: readonly { key: string; label: string; value: number; display: string }[];
  label: string;
  stacked?: boolean;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className={s.rank} aria-label={label} data-stacked={stacked || undefined}>
      {items.map((it) => (
        <li key={it.key} className={s.rankRow}>
          <span className={s.rankLabel}>{it.label}</span>
          <span className={s.rankBar}>
            <i style={{ width: `${(it.value / max) * 100}%` }} />
          </span>
          <span className={s.rankValue}>{it.display}</span>
        </li>
      ))}
    </ul>
  );
}

/** How a figure moved against the period before it: the share it changed by, or "new" when there was none before. */
export interface Change {
  direction: "up" | "down" | "flat" | "new";
  /** Whole percent, rounded; null for "new". */
  percent: number | null;
}

export function changeOf(current: number, previous: number): Change {
  if (previous === 0) {
    return current === 0 ? { direction: "flat", percent: 0 } : { direction: "new", percent: null };
  }
  const percent = Math.round(((current - previous) / Math.abs(previous)) * 100);
  return { direction: percent > 0 ? "up" : percent < 0 ? "down" : "flat", percent };
}

/**
 * A figure's change against the period before it, in words ("↑ 12% vs the 30 days before"), green when it moved
 * the good way and red when the bad way. `upIsGood={false}` for a figure that should fall (refunds, returns).
 */
export function FigureChange({
  current,
  previous,
  against,
  upIsGood = true,
  look = "text",
}: {
  current: number;
  previous: number;
  /** What it is compared with, said after "vs": "the 30 days before". */
  against: string;
  upIsGood?: boolean;
  /** `text` (the default): a coloured line. `chip`: the same words in a small pill on a soft tint of the colour. */
  look?: "text" | "chip";
}) {
  const t = useT();
  const change = changeOf(current, previous);
  const tone =
    change.direction === "up"
      ? upIsGood
        ? "good"
        : "bad"
      : change.direction === "down"
        ? upIsGood
          ? "bad"
          : "good"
        : undefined;
  const text =
    change.direction === "new"
      ? t("inputs.change.new", { against })
      : change.direction === "flat"
        ? t("inputs.change.flat", { against })
        : t("inputs.change.moved", {
            arrow: change.direction === "up" ? "↑" : "↓",
            percent: Math.abs(change.percent ?? 0),
            against,
          });
  return (
    <span className={s.change} data-tone={tone} data-look={look === "chip" ? "chip" : undefined}>
      {text}
    </span>
  );
}

/**
 * What waits for someone, one row each: its name and how many, the row opening the list of them. A row with
 * nothing waiting stays, quiet, so the list keeps its shape; when nothing waits anywhere, `allClear` says so.
 */
export function TaskList({
  label,
  items,
  allClear,
}: {
  label: string;
  items: readonly {
    key: string;
    label: string;
    count: number | undefined;
    icon?: FigIcon;
    onOpen: () => void;
  }[];
  allClear?: string;
}) {
  const waiting = items.some((i) => (i.count ?? 0) > 0);
  return (
    <section className={s.tasks} aria-label={label}>
      <ul className={s.taskList}>
        {items.map((item) => {
          const Mark = item.icon;
          const n = item.count;
          return (
            <li key={item.key}>
              <button
                type="button"
                className={s.task}
                data-waiting={(n ?? 0) > 0 || undefined}
                onClick={item.onOpen}
              >
                {Mark ? <Mark size={16} stroke={1.7} /> : null}
                <span className={s.taskLabel}>{item.label}</span>
                <span className={s.taskCount}>{n === undefined ? "–" : n}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!waiting && allClear ? <p className={s.taskClear}>{allClear}</p> : null}
    </section>
  );
}
