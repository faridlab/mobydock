import { type RefObject, useEffect, useRef, useState } from "react";
import { formatCompactCount, formatNumber } from "@/lib/format";
import s from "./listTabs.module.css";

/** One tab of a list, as drawn. */
export interface ListTabItem {
  id: string;
  label: string;
  /** Rows the tab holds; absent while unknown or when counting failed, and then no number shows. */
  count?: number;
  /** Draws the count as a pill: work waiting on the reader. */
  attention?: boolean;
}

/**
 * A count as a tab shows it: nothing for zero or unknown, the number itself up to 999, then its compact exact
 * form ("5.8k", "5,8rb"): never "99+", which would hide how much work waits.
 */
export function tabCount(count: number | undefined): string | undefined {
  if (count === undefined || count <= 0) return undefined;
  return count > 99 ? formatCompactCount(count) : formatNumber(count);
}

/**
 * A list's status tabs: one row, underlined, each tab a named filter with how many rows it holds.
 *
 * The tabs keep a fixed order. A tab that holds nothing stays in its place, dimmed, with no number, so a
 * tab never moves under the reader's finger as counts change. A row too long for the screen scrolls
 * sideways, snapping to each tab, fading at the end that has more, with the chosen tab scrolled into view.
 * One tab chooses nothing, so a list with one draws no row at all.
 */
export function ListTabs({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly ListTabItem[];
  value: string;
  onChange: (id: string) => void;
  /** What the tabs choose between, for assistive technology. */
  label: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const edges = useHiddenEdges(track, items.length);
  // The chosen tab in sight, on arrival from a link as much as after a click.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolled again whenever the chosen tab changes
  useEffect(() => {
    const el = track.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && typeof el.scrollIntoView === "function")
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [value]);
  if (items.length < 2) return null;
  return (
    <div
      ref={track}
      className={s.track}
      role="tablist"
      aria-label={label}
      data-hidden-edges={edges}
    >
      {items.map((t) => {
        const shown = tabCount(t.count);
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === value}
            data-tab={t.id}
            data-empty={t.count === 0 || undefined}
            className={s.tab}
            onClick={() => onChange(t.id)}
          >
            {t.label}
            {shown ? (
              <span className={t.attention ? s.pill : s.count} data-count>
                {shown}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Which ends of a scrolling row have tabs out of sight: "start", "end", "both", or undefined when
 * everything shows. The row fades at those ends only, so a cut-off tab reads as "more this way".
 */
function useHiddenEdges(
  ref: RefObject<HTMLElement | null>,
  size: number,
): "start" | "end" | "both" | undefined {
  const [edges, setEdges] = useState<"start" | "end" | "both" | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the number of tabs changes
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const before = el.scrollLeft > 1;
      const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges(before && after ? "both" : before ? "start" : after ? "end" : undefined);
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [ref, size]);
  return edges;
}
