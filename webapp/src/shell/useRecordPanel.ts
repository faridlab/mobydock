import { useMediaQuery } from "@mantine/hooks";
import { useEffect } from "react";
import { PANEL_BESIDE_QUERY, usePanel } from "./panel";

/**
 * Folds the record panel away while the screen that calls it is on the page, and brings it back when the screen
 * goes, if it was open when the screen opened. For a screen that needs the room the panel takes (a form, a long
 * editor): the records stay among the panel's tabs, folded and not closed. A panel the person had already folded
 * is left as it was.
 */
export function useFoldRecordPanel(): void {
  useEffect(() => {
    const { tabs, collapsed, setCollapsed } = usePanel.getState();
    if (tabs.length === 0 || collapsed) return;
    setCollapsed(true);
    // On a phone the panel is a sheet over the whole screen: it never comes back by itself.
    return () => {
      if (panelCanStandBeside()) usePanel.getState().setCollapsed(false);
    };
  }, []);
}

/** Can the panel stand beside the screen now? Read at the moment it is asked; no media queries reads as wide. */
function panelCanStandBeside(): boolean {
  return typeof window === "undefined" || typeof window.matchMedia !== "function"
    ? true
    : window.matchMedia(PANEL_BESIDE_QUERY).matches;
}

/**
 * On a phone, fold the record panel away whenever the screen changes (`pathname`), and on the first screen shown.
 * There the panel is a sheet over the whole screen, so a record left open would hide every screen the person goes
 * to next: the tab bar's, the drawer's or a link's. The records stay among its tabs, folded. On a wide screen,
 * where the panel stands beside the screen, its tabs follow the person across screens as before.
 */
export function useFoldPanelOnPhoneNavigation(pathname: string): void {
  const beside = useRecordPanelBeside();
  // biome-ignore lint/correctness/useExhaustiveDependencies: folds on every change of screen, keyed on the path
  useEffect(() => {
    if (beside) return;
    const { tabs, collapsed, setCollapsed } = usePanel.getState();
    if (tabs.length > 0 && !collapsed) setCollapsed(true);
  }, [pathname, beside]);
}

/**
 * Whether the record panel can stand beside the screen at this width. Narrower, it only slides in over the
 * screen, so an action that exists to keep a record beside the list has no place there. Unknown (no media
 * queries) reads as wide.
 */
export function useRecordPanelBeside(): boolean {
  return useMediaQuery(PANEL_BESIDE_QUERY, true, { getInitialValueInEffect: false }) ?? true;
}
