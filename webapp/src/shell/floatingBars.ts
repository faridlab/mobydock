import { useLayoutEffect } from "react";
import { create } from "zustand";

/**
 * The bars that float over the foot of the screen (a pinned save bar, a phone's sticky action bar), with how tall
 * each one is. Anything else parked at the foot of the screen (the record panel's "show" button) reads the
 * tallest and rises above it, so a floating bar never covers it.
 */
interface FloatingBars {
  heights: Record<string, number>;
  report: (id: string, height: number) => void;
  clear: (id: string) => void;
}

export const useFloatingBars = create<FloatingBars>((set) => ({
  heights: {},
  report: (id, height) =>
    set((st) => (st.heights[id] === height ? st : { heights: { ...st.heights, [id]: height } })),
  clear: (id) =>
    set((st) => {
      if (!(id in st.heights)) return st;
      const { [id]: _gone, ...rest } = st.heights;
      return { heights: rest };
    }),
}));

/** The height of the tallest floating bar on screen, or 0 when none floats. */
export const floatingClearance = (heights: Record<string, number>): number =>
  Object.values(heights).reduce((tallest, h) => Math.max(tallest, h), 0);

/** How far above the foot of the screen a floating bar's top sits: its height and the 16px it floats by. */
export const FLOAT_GAP = 16;

/**
 * Report an element as a floating bar while `floating` is true, with its height kept current. Nothing is
 * reported while it sits in the page's flow.
 */
export function useReportFloatingBar(id: string, element: HTMLElement | null, floating: boolean) {
  const report = useFloatingBars((st) => st.report);
  const clear = useFloatingBars((st) => st.clear);
  useLayoutEffect(() => {
    if (!element || !floating) {
      clear(id);
      return;
    }
    report(id, element.getBoundingClientRect().height);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => report(id, element.getBoundingClientRect().height));
      observer.observe(element);
    }
    return () => {
      observer?.disconnect();
      clear(id);
    };
  }, [id, element, floating, report, clear]);
}
