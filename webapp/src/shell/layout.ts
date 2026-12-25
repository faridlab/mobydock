/**
 * The frame drawn around every screen, chosen by the product once at startup (`setLayout` in `src/main.tsx`).
 *
 * - `rail` (the default): an icon rail of apps on the ground, then one card holding the open app's sidebar and
 *   the screen. No header: the search heads the sidebar, the inbox and the person sit at the rail's foot.
 * - `rail-full`: the same frame, but the sidebar lists every app and every screen at once, each app under its own
 *   heading and open, a screen the caller may not open listed locked. The rail stays as a quick way to a group; on a
 *   phone the drawer holds the full list alone.
 * - `sidebar-header`: one labelled sidebar that lists every app by name and opens the current app's screens under
 *   it, and a header bar over the screen holding the search, the inbox and the person.
 *
 * Both are built from the same shell parts (the menu registry, the search palette, the inbox, the person's menu,
 * the record panel), and every extension point (`setMenu`, `setProductMark`, `setMenuCounts`, …) fills either.
 * A product's colours and type stay tokens; a preset only changes where the parts stand.
 */
export type LayoutPreset = "rail" | "rail-full" | "sidebar-header";

export const LAYOUT_PRESETS: readonly LayoutPreset[] = ["rail", "rail-full", "sidebar-header"];

let preset: LayoutPreset = "rail";

/** Choose the frame. Call before the first render; a name the skeleton does not know keeps the default. */
export function setLayout(next: LayoutPreset): void {
  preset = LAYOUT_PRESETS.includes(next) ? next : "rail";
}

/** The frame the product chose, `rail` when it chose none. */
export const layoutPreset = (): LayoutPreset => preset;

/** Back to the default frame (a test seam). */
export function resetLayout(): void {
  preset = "rail";
}
