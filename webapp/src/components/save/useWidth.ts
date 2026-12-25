import { useLayoutEffect, useState } from "react";

/**
 * The width of an element, read before the first paint and again whenever it changes, so a layout picked by
 * the room it has (not the window's) never shows the wrong one first. Zero until the element is on the page.
 */
export function useWidth(element: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}
