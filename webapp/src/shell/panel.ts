import { create } from "zustand";
import { panelLook } from "./panelLook";

/**
 * The record panel beside the screen: records opened from lists as tabs, the one in view, whether the panel is
 * folded away, and its width. Kept in this browser, so the tabs follow the person across screens and reloads.
 */
export interface PanelTab {
  /** `<resource>:<id>`, so a record opens once however often it is chosen. */
  key: string;
  resource: string;
  id: string;
  /** The record's name once it has been read; the tab shows the resource and a short id until then. */
  title?: string;
}

/** Where the shell is wide enough for the panel to stand beside the screen; narrower, it slides in over it. */
export const PANEL_BESIDE_QUERY = "(min-width: 48em)";

export const PANEL_WIDTH = { initial: 408, min: 360, max: 640 } as const;
/** More tabs than this and the oldest one not in view closes. */
export const MAX_TABS = 8;

const KEY = "bb.panel";

interface Saved {
  tabs: PanelTab[];
  active: string | null;
  collapsed: boolean;
  width: number;
}

export const clampPanelWidth = (w: number): number =>
  Math.round(Math.min(PANEL_WIDTH.max, Math.max(PANEL_WIDTH.min, w)));

function load(): Saved {
  const empty: Saved = { tabs: [], active: null, collapsed: false, width: PANEL_WIDTH.initial };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    if (!raw || !Array.isArray(raw.tabs)) return empty;
    const tabs = raw.tabs
      .filter((t): t is PanelTab => typeof t?.resource === "string" && typeof t?.id === "string")
      .map((t) => ({
        key: `${t.resource}:${t.id}`,
        resource: t.resource,
        id: t.id,
        title: t.title,
      }))
      .slice(-MAX_TABS);
    const active = tabs.some((t) => t.key === raw.active)
      ? (raw.active as string)
      : (tabs.at(-1)?.key ?? null);
    return {
      tabs,
      active,
      collapsed: Boolean(raw.collapsed),
      width: typeof raw.width === "number" ? clampPanelWidth(raw.width) : PANEL_WIDTH.initial,
    };
  } catch {
    return empty;
  }
}

function save(state: Saved): void {
  try {
    const { tabs, active, collapsed, width } = state;
    localStorage.setItem(KEY, JSON.stringify({ tabs, active, collapsed, width }));
  } catch {
    // Not kept: the panel still works for this visit.
  }
}

interface PanelState extends Saved {
  /** The ids of the list on screen for a resource, in its order: the panel steps through them. */
  siblings: Record<string, readonly string[]>;
  open: (resource: string, id: string) => void;
  close: (key: string) => void;
  activate: (key: string) => void;
  /** Swap the record in view for another of the same list (stepping), keeping its place among the tabs. */
  replace: (key: string, id: string) => void;
  setTitle: (key: string, title: string) => void;
  setCollapsed: (collapsed: boolean) => void;
  setWidth: (width: number) => void;
  setSiblings: (resource: string, ids: readonly string[]) => void;
  /** For tests, or a sign-out: no tabs, nothing kept. */
  reset: () => void;
}

export const usePanel = create<PanelState>((set, get) => {
  const persist = (next: Partial<PanelState>) => {
    set(next);
    save(get());
  };
  return {
    ...load(),
    siblings: {},
    open: (resource, id) => {
      const key = `${resource}:${id}`;
      const { tabs } = get();
      // A drawer shows one record at a time: opening another replaces it.
      if (panelLook().chrome === "drawer") {
        const kept = tabs.find((t) => t.key === key);
        persist({ tabs: [kept ?? { key, resource, id }], active: key, collapsed: false });
        return;
      }
      let next = tabs.some((t) => t.key === key) ? tabs : [...tabs, { key, resource, id }];
      // A ninth tab closes the oldest one not in view.
      while (next.length > MAX_TABS) next = next.slice(1);
      persist({ tabs: next, active: key, collapsed: false });
    },
    close: (key) => {
      const { tabs, active } = get();
      const at = tabs.findIndex((t) => t.key === key);
      const next = tabs.filter((t) => t.key !== key);
      const nextActive =
        active === key ? (next[Math.min(at, next.length - 1)]?.key ?? null) : active;
      persist({ tabs: next, active: nextActive });
    },
    activate: (key) => persist({ active: key, collapsed: false }),
    replace: (key, id) => {
      const { tabs } = get();
      const tab = tabs.find((t) => t.key === key);
      if (!tab) return;
      const nextKey = `${tab.resource}:${id}`;
      // Stepping onto a record already open elsewhere among the tabs: that tab comes into view instead.
      if (tabs.some((t) => t.key === nextKey)) {
        persist({ tabs: tabs.filter((t) => t.key !== key), active: nextKey });
        return;
      }
      persist({
        tabs: tabs.map((t) => (t.key === key ? { key: nextKey, resource: t.resource, id } : t)),
        active: nextKey,
      });
    },
    setTitle: (key, title) => {
      const { tabs } = get();
      if (tabs.find((t) => t.key === key)?.title === title) return;
      persist({ tabs: tabs.map((t) => (t.key === key ? { ...t, title } : t)) });
    },
    setCollapsed: (collapsed) => persist({ collapsed }),
    setWidth: (width) => persist({ width: clampPanelWidth(width) }),
    setSiblings: (resource, ids) =>
      set((st) => ({ siblings: { ...st.siblings, [resource]: ids } })),
    reset: () => {
      set({ tabs: [], active: null, collapsed: false, width: PANEL_WIDTH.initial, siblings: {} });
      try {
        localStorage.removeItem(KEY);
      } catch {
        // nothing kept
      }
    },
  };
});
