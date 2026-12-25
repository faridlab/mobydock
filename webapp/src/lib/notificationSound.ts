import { useSyncExternalStore } from "react";

/**
 * An optional sound for a notification that arrives while the app is open.
 *
 * It is **off** until a person switches it on, and the choice is kept in this browser (`localStorage` key
 * `bb.notificationSound`), like the language and the look: it follows the device, not the account, since a sound
 * wanted on the shop-floor computer is not wanted on a phone in a meeting. A product places the switch
 * (`NotificationSoundSwitch`) wherever its settings live and marks the notifications that deserve a sound
 * (`sound: true` on the `toast` it answers, see `@/shell/inboxNotifications`).
 *
 * The sound is a short, soft two-note chime made with WebAudio, so nothing is downloaded. Browsers keep a page
 * silent until the person has touched it, so the first interaction (a click, a key, a tap) prepares the audio and
 * nothing plays before it; a browser that still refuses, or has no WebAudio, is simply silent, never an error.
 *
 * Plain TypeScript apart from the React hook, so it can be tested on its own.
 */

const KEY = "bb.notificationSound";

/** The notes of the chime in hertz, each a little after the last: E5 then A5. */
const NOTES = [659.25, 880] as const;
const NOTE_GAP_S = 0.16;
const NOTE_LENGTH_S = 0.55;
/** Quiet on purpose: a chime beside someone working, not an alarm. */
const PEAK_GAIN = 0.07;

const listeners = new Set<() => void>();
let enabled = read();
let touched = false;
let context: AudioContext | null = null;

function read(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

function announce(): void {
  for (const listener of listeners) listener();
}

function audioContext(): AudioContext | null {
  if (context) return context;
  try {
    const Ctor: typeof AudioContext | undefined =
      typeof window === "undefined"
        ? undefined
        : (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    context = Ctor ? new Ctor() : null;
  } catch {
    context = null;
  }
  return context;
}

/** Make the audio ready; only called from a person's own gesture, which is what lets a browser start it. */
function prepare(): void {
  if (!enabled || !hasTouched()) return;
  const ctx = audioContext();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
}

const GESTURES = ["pointerdown", "keydown", "touchstart", "click"] as const;

function onGesture(): void {
  touched = true;
  for (const type of GESTURES) window.removeEventListener(type, onGesture, true);
  prepare();
}

function watchGestures(): void {
  if (typeof window === "undefined") return;
  for (const type of GESTURES) window.addEventListener(type, onGesture, true);
}

watchGestures();

/** Whether the person has touched the page yet, the earliest a browser lets it make a sound. */
function hasTouched(): boolean {
  if (touched) return true;
  try {
    return typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive === true;
  } catch {
    return false;
  }
}

/** Whether the sound is switched on in this browser. Off until a person turns it on. */
export const getNotificationSound = (): boolean => enabled;

/** Switch the sound on or off in this browser. */
export function setNotificationSound(on: boolean): void {
  if (on === enabled) return;
  enabled = on;
  try {
    if (on) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage that refuses only means the choice lasts until the page closes.
  }
  if (on) prepare();
  announce();
}

function chime(ctx: AudioContext): void {
  const start = ctx.currentTime + 0.02;
  NOTES.forEach((hertz, i) => {
    const at = start + i * NOTE_GAP_S;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(hertz, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_LENGTH_S);
    tone.connect(gain);
    gain.connect(ctx.destination);
    tone.start(at);
    tone.stop(at + NOTE_LENGTH_S + 0.05);
  });
}

/**
 * Play the chime if the sound is switched on and the person has touched the page. Otherwise, and whenever the
 * browser refuses, nothing happens and nothing is thrown. `force` plays it whatever the switch says, for the
 * preview a person hears when they turn the sound on.
 */
export function playNotificationSound(options: { force?: boolean } = {}): void {
  if (!(enabled || options.force) || !hasTouched()) return;
  try {
    const ctx = audioContext();
    if (!ctx) return;
    const play = () => {
      if (ctx.state === "running") chime(ctx);
    };
    if (ctx.state === "suspended") void ctx.resume().then(play, () => {});
    else play();
  } catch {
    // A browser that blocks playback is silent, not broken.
  }
}

/** React to the sound being switched on or off; the person's choice, read live. */
export function useNotificationSound(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getNotificationSound,
    () => false,
  );
}

if (typeof window !== "undefined") {
  // Another tab of the same browser changed the choice.
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY && event.key !== null) return;
    const next = read();
    if (next === enabled) return;
    enabled = next;
    announce();
  });
}

/** Forget what the module has learned, so a test starts from a page nobody has touched (test seam). */
export function resetNotificationSound(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
  enabled = false;
  touched = false;
  context = null;
  if (typeof window !== "undefined") {
    for (const type of GESTURES) window.removeEventListener(type, onGesture, true);
    watchGestures();
  }
  announce();
}
