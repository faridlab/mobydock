import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { formatNumber } from "@/lib/format";
import s from "./desk.module.css";

/**
 * Tabs over a list, each naming one view of it and how many rows it holds.
 *
 * Tabs, not filter chips: only one view is open at a time, and a tab says "you
 * are here" where a chip suggests it can be combined with the others. A count
 * that has not arrived yet is left off rather than shown as a zero.
 */
export function CountTabs<V extends string>({
  items,
  value,
  onChange,
  label,
  aside,
  variant = "underline",
}: {
  items: { value: V; label: string; count?: number | string }[];
  value: V;
  onChange: (value: V) => void;
  /** What the tabs choose between, for assistive technology. */
  label: string;
  /** Controls that belong to the row but are not views: a mode switch, saved views. */
  aside?: ReactNode;
  /** `segment`: a grey track with the chosen tab lifted, for a list's own toolbar. */
  variant?: "underline" | "segment";
}) {
  const track = useRef<HTMLDivElement>(null);
  const edges = useHiddenEdges(track, variant === "segment");
  if (variant === "segment")
    return (
      <div
        ref={track}
        className={s.segList}
        role="tablist"
        aria-label={label}
        data-hidden-edges={edges}
      >
        {items.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={t.value === value}
            className={s.seg}
            onClick={() => onChange(t.value)}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className={s.segCount}>
                {typeof t.count === "number" ? formatNumber(t.count) : t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    );
  return (
    <div className={s.ctabs}>
      <div className={s.ctabList} role="tablist" aria-label={label}>
        {items.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={t.value === value}
            className={s.ctab}
            onClick={() => onChange(t.value)}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className={s.ctabCount}>
                {typeof t.count === "number" ? formatNumber(t.count) : t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {aside ? <div className={s.ctabsAside}>{aside}</div> : null}
    </div>
  );
}

/**
 * Which ends of a scrolling row have tabs out of sight: "start", "end", "both",
 * or undefined when everything shows. The row fades at those ends only, so a
 * cut-off tab reads as "more this way" rather than as a clipped word.
 */
function useHiddenEdges(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
): "start" | "end" | "both" | undefined {
  const [edges, setEdges] = useState<"start" | "end" | "both" | undefined>();
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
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
  }, [ref, active]);
  return edges;
}
