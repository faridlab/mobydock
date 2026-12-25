import { useEffect, useRef } from "react";

/**
 * Run `action` when Escape is pressed on the page — for a form screen's Cancel,
 * so the key does on a page what it already does in a dialog.
 *
 * A page cannot simply listen for Escape, because on a screen full of inputs the
 * key usually already means something. Two guards decide whether it is ours:
 *
 * 1. A combobox whose list is open marks its own target with
 *    `data-mantine-stop-propagation`. Mantine's Modal reads exactly that
 *    attribute for exactly this reason — Escape there closes the list, not the
 *    dialog — and a page owes the same courtesy.
 * 2. Any other floating layer that is open: a calendar, a menu, a dialog. This
 *    is the case Mantine's own rule misses — a date field keeps focus on its
 *    input while its calendar is open, so the marker above never appears and
 *    Escape would otherwise close the calendar AND leave the screen.
 *
 *    Each of those is matched by a marker that means OPEN, not merely present.
 *    That distinction is the whole difficulty: a `Select` keeps its listbox
 *    mounted between visits, so a form with seven of them has seven closed
 *    `role="listbox"` elements sitting in the document at all times, and a check
 *    for one would disable Escape permanently. A combobox target's
 *    `aria-expanded` is per-state, and a calendar, menu and dialog are each
 *    unmounted when closed.
 *
 * Listening on `window` in the capture phase (rather than on a wrapper) is what
 * makes the guards possible: it sees the key before anything closes, so the
 * layer that owns Escape is still in the document to be found. Portalled
 * dropdowns would reach a React wrapper too — React events cross portals — but
 * by then whether one is open cannot be told.
 */
export function useEscapeKey(action: () => void, active = true) {
  // Held in a ref so a handler rebuilt on every render does not re-subscribe.
  const latest = useRef(action);
  latest.current = action;

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      const target = event.target as HTMLElement | null;
      if (target?.getAttribute?.("data-mantine-stop-propagation") === "true") return;
      if (
        document.querySelector(
          '[role="combobox"][aria-expanded="true"],[data-dates-dropdown],[role="dialog"],[role="menu"]',
        )
      ) {
        return;
      }
      latest.current();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [active]);
}
