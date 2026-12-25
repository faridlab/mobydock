import { useEffect, useState } from "react";

/** The part of the page a person can see: its top edge in the layout and its height, in CSS pixels. */
export interface ViewportBox {
  top: number;
  height: number;
}

/** What `window.visualViewport` says, enough to place a layer on it. */
interface VisualViewportLike {
  offsetTop: number;
  height: number;
}

/**
 * The box of the visible page, or null when the browser has no visual viewport. On a phone the on-screen
 * keyboard shrinks the visual viewport and, on some browsers, scrolls it down the page; a layer fixed to this
 * box keeps its foot (a composer) just above the keyboard instead of under it.
 */
export function viewportBox(viewport: VisualViewportLike | null | undefined): ViewportBox | null {
  if (!viewport) return null;
  return { top: Math.max(0, Math.round(viewport.offsetTop)), height: Math.round(viewport.height) };
}

/**
 * The visible page's box, read again whenever the keyboard opens or closes, the page zooms or the visible part
 * scrolls. Null where there is no visual viewport (and while `enabled` is false), so a caller falls back to
 * filling the layout viewport.
 */
export function useVisualViewport(enabled = true): ViewportBox | null {
  const [box, setBox] = useState<ViewportBox | null>(() =>
    enabled && typeof window !== "undefined" ? viewportBox(window.visualViewport) : null,
  );
  useEffect(() => {
    if (!enabled || typeof window === "undefined" || !window.visualViewport) {
      setBox(null);
      return;
    }
    const viewport = window.visualViewport;
    const read = () =>
      setBox((current) => {
        const next = viewportBox(viewport);
        return current && next && current.top === next.top && current.height === next.height
          ? current
          : next;
      });
    read();
    viewport.addEventListener("resize", read);
    viewport.addEventListener("scroll", read);
    return () => {
      viewport.removeEventListener("resize", read);
      viewport.removeEventListener("scroll", read);
    };
  }, [enabled]);
  return box;
}
