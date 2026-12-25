/**
 * How the interface looks: light, dark, or whatever the device is set to.
 *
 * A person picks one of three (`chooseAppearance`): **System** follows the device's own light or dark setting and
 * changes with it while the app is open, **Light** and **Dark** stay as picked. The choice is kept in this browser
 * (`localStorage` key `bb.appearance`), so it is the look the next visit opens in. A browser that has not chosen
 * is on Light (`DEFAULT_APPEARANCE`): the dark look is offered, never imposed on someone who did not ask for it.
 *
 * What the screen paints is the *scheme* (`resolvedScheme`): always `light` or `dark`. It is written onto
 * `<html data-mantine-color-scheme>`, which is where the design tokens (`components/theme/tokens.css`) and Mantine
 * both look, and onto `color-scheme`, so the browser's own scrollbars and form controls follow.
 *
 * Plain TypeScript with no React or Mantine, so it can run before the first render and be tested on its own;
 * `useResolvedScheme` is the hook for a component that needs to know.
 */

export const APPEARANCES = ["system", "light", "dark"] as const;
export type Appearance = (typeof APPEARANCES)[number];
export type ColorScheme = "light" | "dark";

const CHOSEN_KEY = "bb.appearance";
const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The look of a browser that has not chosen. */
export const DEFAULT_APPEARANCE: Appearance = "light";

const isAppearance = (value: unknown): value is Appearance =>
  (APPEARANCES as readonly unknown[]).includes(value);

const listeners = new Set<() => void>();
let current: Appearance = chosenAppearance() ?? DEFAULT_APPEARANCE;
let locked = false;

/** The look this person chose in this browser (`chooseAppearance`), or null when they have not. */
export function chosenAppearance(): Appearance | null {
  try {
    const saved = localStorage.getItem(CHOSEN_KEY);
    return isAppearance(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Whether the device is set to dark right now. */
function deviceIsDark(): boolean {
  try {
    return typeof window !== "undefined" && Boolean(window.matchMedia?.(DARK_QUERY).matches);
  } catch {
    return false;
  }
}

/** The look in use: the person's choice, or the default. */
export const getAppearance = (): Appearance => current;

/**
 * The scheme to paint now. A product that offers no choice (`setAppearanceChoice(false)` in `@/shell/menus`)
 * keeps the light look whatever a browser holds or the device is set to.
 */
export function resolvedScheme(): ColorScheme {
  if (locked) return "light";
  if (current === "system") return deviceIsDark() ? "dark" : "light";
  return current;
}

/** Write the scheme onto the page, so every token and every Mantine component reads the same one. */
export function applyScheme(): void {
  if (typeof document === "undefined") return;
  const scheme = resolvedScheme();
  const root = document.documentElement;
  if (root.getAttribute("data-mantine-color-scheme") !== scheme) {
    root.setAttribute("data-mantine-color-scheme", scheme);
  }
  root.style.colorScheme = scheme;
}

function changed(): void {
  applyScheme();
  for (const l of listeners) l();
}

/** Be told when the scheme may have changed (a pick, the device's setting, another tab). */
export function subscribeAppearance(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A person's own pick: switch now and keep it in this browser, so it is the look the next visit opens in. */
export function chooseAppearance(appearance: Appearance): void {
  try {
    localStorage.setItem(CHOSEN_KEY, appearance);
  } catch {
    // Not kept: the choice still holds for this visit.
  }
  current = appearance;
  changed();
}

/** Hold the light look whatever is chosen or set on the device (a product with a light-only design). */
export function lockAppearance(on: boolean): void {
  if (locked === on) return;
  locked = on;
  changed();
}

/** Back to the default with nothing kept and nothing locked (test seam). */
export function resetAppearance(): void {
  try {
    localStorage.removeItem(CHOSEN_KEY);
  } catch {
    // Nothing kept to forget.
  }
  current = DEFAULT_APPEARANCE;
  locked = false;
  changed();
}

// The device's own setting changes while the app is open (an evening schedule, a switch in the system menu):
// System follows it. A pick made in another tab of this browser arrives as a storage event.
if (typeof window !== "undefined") {
  try {
    window.matchMedia?.(DARK_QUERY).addEventListener?.("change", () => {
      if (current === "system") changed();
    });
  } catch {
    // No media queries here: System reads as light.
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== CHOSEN_KEY && event.key !== null) return;
    const next = chosenAppearance() ?? DEFAULT_APPEARANCE;
    if (next === current) return;
    current = next;
    changed();
  });
}

// Before the first render, so the first paint is already in the right look.
applyScheme();
