import { create } from "zustand";

/**
 * Short confirmations raised from anywhere and drawn by the app's shell.
 *
 * Shared code (the CRUD engine's undo, the people desks) raises them, so the
 * queue lives here rather than in either app's own store.
 */

export interface ToastMessage {
  id: number;
  text: string;
  /** Something the message needs a person to be able to DO — the "Undo" beside a
   *  field that was just saved. A toast carrying one lives longer than a plain
   *  confirmation: an offer nobody has time to read is not an offer. */
  action?: { label: string; run: () => void };
}

interface ToastState {
  toasts: ToastMessage[];
  /** `long` keeps a plain confirmation up as long as one with an action: for a line carrying a value to copy. */
  toast: (text: string, action?: ToastMessage["action"], options?: { long?: boolean }) => void;
  dismissToast: (id: number) => void;
}

let toastSeq = 0;

/** How long a confirmation stays up, and how long one stays up when it is also
 *  offering an action — long enough to notice the wrong value and reach for it. */
const TOAST_MS = 3500;
const ACTION_TOAST_MS = 12000;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  toast: (text, action, options) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, text, action }] }));
    // Auto-dismiss, but only if nothing else already cleared it.
    setTimeout(
      () => {
        if (get().toasts.some((t) => t.id === id)) get().dismissToast(id);
      },
      action || options?.long ? ACTION_TOAST_MS : TOAST_MS,
    );
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Raise a toast. Stable across renders. */
export const useToast = () => useToasts((s) => s.toast);
