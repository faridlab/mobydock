import { useSyncExternalStore } from "react";

/**
 * Installing the app on the device's home screen or desktop.
 *
 * Chromium browsers (Chrome and Edge on Android and on a computer) announce that the app can be installed with a
 * `beforeinstallprompt` event, once, early in the page's life, and let the page show the browser's own dialog
 * later from a click. Safari on iPhone and iPad announces nothing: the person adds it from the share sheet, and
 * only a page of instructions can say so. This module keeps the announcement, so the install page can offer the
 * dialog when there is one and the instructions in every case.
 */

/** The event Chromium fires; not in the DOM typings. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** What the person did with the browser's dialog; `unavailable` when the browser never offered it. */
export type InstallOutcome = "accepted" | "dismissed" | "unavailable";

export interface InstallState {
  /** The browser has offered its install dialog and it has not been used yet. */
  canPrompt: boolean;
  /** The app has been installed in this browser (the dialog was accepted, or the browser said so). */
  installed: boolean;
}

/** The kind of device, for choosing which instructions to show first. */
export type InstallPlatform = "ios" | "android" | "desktop";

let offered: BeforeInstallPromptEvent | null = null;
let state: InstallState = { canPrompt: false, installed: false };
const listeners = new Set<() => void>();
let watching = false;

function set(next: InstallState): void {
  if (next.canPrompt === state.canPrompt && next.installed === state.installed) return;
  state = next;
  for (const listener of listeners) listener();
}

/**
 * Starts listening for the browser's announcement. Call it once, as early as the page can (`main.tsx`): the event
 * fires before the app's screens exist and is not repeated. Safe to call again; it answers a function that stops
 * listening, for tests.
 */
export function watchInstallPrompt(target: Window = window): () => void {
  if (watching) return () => {};
  watching = true;
  const onOffer = (event: Event): void => {
    // The browser's own mini bar would otherwise appear on its own schedule; the install page asks when the person does.
    event.preventDefault();
    offered = event as BeforeInstallPromptEvent;
    set({ ...state, canPrompt: true });
  };
  const onInstalled = (): void => {
    offered = null;
    set({ canPrompt: false, installed: true });
  };
  target.addEventListener("beforeinstallprompt", onOffer);
  target.addEventListener("appinstalled", onInstalled);
  return () => {
    target.removeEventListener("beforeinstallprompt", onOffer);
    target.removeEventListener("appinstalled", onInstalled);
    watching = false;
    offered = null;
    state = { canPrompt: false, installed: false };
  };
}

/** Shows the browser's install dialog, once; the offer is spent whatever the person chooses. */
export async function promptInstall(): Promise<InstallOutcome> {
  const event = offered;
  if (!event) return "unavailable";
  offered = null;
  set({ ...state, canPrompt: false });
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "accepted") set({ canPrompt: false, installed: true });
  return outcome;
}

/** The install state, read by a component; it redraws when the browser's offer arrives or is used. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

/** Whether the page is already running as an installed app (a home-screen app, or a window of its own). */
export function isInstalledApp(win: Window = window): boolean {
  const standalone = win.matchMedia?.("(display-mode: standalone)").matches === true;
  // Safari on iPhone and iPad has its own flag for a home-screen app.
  return standalone || (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** The device kind, from the browser's own description of itself. iPadOS says it is a Mac; a touch screen gives it away. */
export function installPlatform(
  userAgent: string = navigator.userAgent,
  touchPoints: number = navigator.maxTouchPoints ?? 0,
): InstallPlatform {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent) && touchPoints > 1) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  return "desktop";
}
