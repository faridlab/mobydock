import { create } from "zustand";

/**
 * The screens a person pinned to the top of the sidebar, from any app, in the order pinned. Kept in this
 * browser; a pin whose screen the menu no longer offers is simply not shown.
 */
export interface Pin {
  appId: string;
  /** The menu item's key. */
  key: string;
}

const KEY = "bb.sidebar.pinned";
/** More pins than this and the oldest one goes. */
export const MAX_PINS = 12;

const same = (a: Pin, b: Pin) => a.appId === b.appId && a.key === b.key;

function load(): Pin[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw)
      ? raw
          .filter((p): p is Pin => typeof p?.appId === "string" && typeof p?.key === "string")
          .map((p) => ({ appId: p.appId, key: p.key }))
          .slice(-MAX_PINS)
      : [];
  } catch {
    return [];
  }
}

function save(pins: Pin[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(pins));
  } catch {
    // Not kept: the pins still work for this visit.
  }
}

interface PinState {
  pins: Pin[];
  isPinned: (pin: Pin) => boolean;
  toggle: (pin: Pin) => void;
  reset: () => void;
}

export const usePins = create<PinState>((set, get) => ({
  pins: load(),
  isPinned: (pin) => get().pins.some((p) => same(p, pin)),
  toggle: (pin) => {
    const { pins } = get();
    const next = pins.some((p) => same(p, pin))
      ? pins.filter((p) => !same(p, pin))
      : [...pins, pin].slice(-MAX_PINS);
    set({ pins: next });
    save(next);
  },
  reset: () => {
    set({ pins: [] });
    try {
      localStorage.removeItem(KEY);
    } catch {
      // nothing kept
    }
  },
}));
