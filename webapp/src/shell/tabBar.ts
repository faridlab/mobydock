import type { ComponentType } from "react";
import { useEffect } from "react";
import { create } from "zustand";
import type { CallerGrants } from "@/auth/callerGrants";
import { holdsPermission, runsModule } from "@/auth/rbac";

/**
 * THE PHONE'S BOTTOM TAB BAR: the few screens a person goes to all day, one tap away at the foot of a phone, with
 * "More" last, which opens the shell's drawer with everything else. A product names its tabs once at startup
 * (`setTabBar`); without any, no bar is drawn. Each tab's live number comes from the menu's count hooks
 * (`setMenuCounts`), under the same key, so the bar and the sidebar never disagree.
 */
export interface TabBarItem {
  /** The menu item key, which also finds the tab's live count (`setMenuCounts`). */
  key: string;
  /** The tab's name; a getter keeps it in the current language. */
  label: string;
  icon: ComponentType<{ size?: number | string; stroke?: number }>;
  /** Where the tab leads. Absent for a tab that does something instead of going somewhere (`onPress`). */
  to?: string;
  /**
   * What the tab does when pressed, in place of leading anywhere: opening the search, say. Such a tab is a button
   * and is never the one in use.
   */
  onPress?: () => void;
  /**
   * The paths that count as being on this tab, as prefixes ("/orders"); "/" matches the home screen only.
   * Absent: `to`.
   */
  match?: readonly string[];
  /**
   * The permission needed to see the tab; a person without it has no tab, and its count is never asked. Absent:
   * shown to everyone. UX only: the server stays the authority.
   */
  permission?: string;
  /**
   * The module the tab belongs to: hidden when the store's session names the modules it runs and
   * this one is not among them. Absent: never hidden for that reason.
   */
  module?: string;
  /**
   * Shown only while this answers true, read each time the bar is drawn: a tab whose permission the product knows
   * by its own means (not the session's grants). Absent: always shown (`permission` and `module` still apply).
   */
  when?: () => boolean;
  /**
   * Whether the caller may not open this tab's screen, read each time the bar is drawn. A locked tab stays in the
   * bar, marked with a lock, and leads where it always did: the product's own route says what is missing. Absent:
   * never locked.
   */
  locked?: () => boolean;
}

/** The paths that count as being on `item`: its `match`, or its `to`, or none for a tab that only acts. */
const pathsOf = (item: TabBarItem): readonly string[] => item.match ?? (item.to ? [item.to] : []);

let items: readonly TabBarItem[] = [];

/** Name the phone's tabs, once at startup. Four is the most that fits beside "More". */
export function setTabBar(next: readonly TabBarItem[]): void {
  items = next.slice(0, 4);
}

/** The product's tabs, in order ("More" is added by the bar itself). */
export const tabBarItems = (): readonly TabBarItem[] => items;

/** The tabs the caller may see: those whose permission they hold and whose module the store runs. */
export function visibleTabs(
  list: readonly TabBarItem[],
  grants: CallerGrants | null,
): readonly TabBarItem[] {
  return list.filter((item) => {
    if (
      item.permission &&
      !(grants && holdsPermission(grants.roles, grants.permissions, item.permission))
    )
      return false;
    if (item.when && !item.when()) return false;
    return !item.module || Boolean(grants && runsModule(grants.contexts, item.module));
  });
}

/** The width under which the bar shows: a phone held upright. */
export const TAB_BAR_QUERY = "(max-width: 639.98px)";

/** Does `pathname` belong to `item`? The home path matches only itself; any other is a prefix at a segment. */
export function onTab(item: TabBarItem, pathname: string): boolean {
  return pathsOf(item).some((p) =>
    p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`),
  );
}

/** The tab `pathname` is on: the one whose match is longest, or undefined (the "More" screens). */
export function activeTab(list: readonly TabBarItem[], pathname: string): TabBarItem | undefined {
  let best: { item: TabBarItem; length: number } | undefined;
  for (const item of list) {
    for (const p of pathsOf(item)) {
      const hit = p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`);
      if (hit && (!best || p.length > best.length)) best = { item, length: p.length };
    }
  }
  return best?.item;
}

/**
 * The screens holding the bar out of the way right now, by a name each chose: a phone's open conversation, whose
 * own composer needs the foot of the screen. The bar shows again once nothing holds it.
 */
interface TabBarHolds {
  holds: Record<string, true>;
  hold: (id: string) => void;
  release: (id: string) => void;
}

export const useTabBarHolds = create<TabBarHolds>((set) => ({
  holds: {},
  hold: (id) => set((st) => (st.holds[id] ? st : { holds: { ...st.holds, [id]: true } })),
  release: (id) =>
    set((st) => {
      if (!st.holds[id]) return st;
      const { [id]: _gone, ...rest } = st.holds;
      return { holds: rest };
    }),
}));

/** Keep the tab bar hidden while `hidden` is true and the caller is on screen. */
export function useHideTabBar(id: string, hidden: boolean): void {
  const hold = useTabBarHolds((st) => st.hold);
  const release = useTabBarHolds((st) => st.release);
  useEffect(() => {
    if (!hidden) {
      release(id);
      return;
    }
    hold(id);
    return () => release(id);
  }, [id, hidden, hold, release]);
}
