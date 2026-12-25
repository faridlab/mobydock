import { type RefObject, useEffect, useState } from "react";

/** Which edges of a sideways-scrolling table have more behind them. */
export interface ScrollEdges {
  /** Columns are hidden past the start (the table has been scrolled right). */
  start: boolean;
  /** Columns are hidden past the end (the table is wider than its room and not scrolled to the end). */
  end: boolean;
}

const NONE: ScrollEdges = { start: false, end: false };

/** The element of the table engine that scrolls sideways (Mantine's scroll area viewport). */
const VIEWPORT = ".mantine-ScrollArea-viewport";

/**
 * Whether the table inside `ref` scrolls sideways and which way there is more to see, so the caller can draw a fade
 * at that edge: a table wider than its card otherwise cuts its last column off with nothing to say it scrolls. The
 * engine's table is fetched lazily and changes width with its page, so the scroller is looked up on every change
 * of the subtree, the size and the scroll position, and the answer is only stored when it differs.
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>(NONE);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const sizes =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    let watched: Element | null = null;

    function measure() {
      const viewport = root?.querySelector<HTMLElement>(VIEWPORT) ?? null;
      // The table's own width changes with its page and its words: watch it as soon as it is there.
      const content = viewport?.firstElementChild ?? null;
      if (content && content !== watched) {
        if (watched) sizes?.unobserve(watched);
        sizes?.observe(content);
        watched = content;
      }
      const next = viewport
        ? {
            start: viewport.scrollLeft > 1,
            end: viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1,
          }
        : NONE;
      setEdges((now) => (now.start === next.start && now.end === next.end ? now : next));
    }

    measure();
    // Scroll events do not bubble; the capture phase sees the viewport's.
    root.addEventListener("scroll", measure, true);
    const changes = new MutationObserver(measure);
    changes.observe(root, { childList: true, subtree: true });
    sizes?.observe(root);
    return () => {
      root.removeEventListener("scroll", measure, true);
      changes.disconnect();
      sizes?.disconnect();
    };
  }, [ref]);

  return edges;
}
