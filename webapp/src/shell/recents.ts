import { create } from "zustand";

/**
 * What a person opened last, for the search palette's empty state: the screens (lists) and records they came from,
 * most recent first, kept in this browser. Opening one again moves it to the top; more than `MAX_RECENTS` and the
 * oldest goes. A screen the menu no longer offers, or a record that is gone, is left out where the palette draws it.
 */
export type Recent =
  | { kind: "screen"; resource: string }
  | { kind: "record"; resource: string; id: string; title?: string };

const KEY = "bb.recents";
/** How many entries are kept, and so shown. */
export const MAX_RECENTS = 5;

const sameAs = (a: Recent, b: Recent) =>
  a.kind === b.kind &&
  a.resource === b.resource &&
  (a.kind === "screen" || (b.kind === "record" && a.id === b.id));

function load(): Recent[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .flatMap((r): Recent[] => {
        if (typeof r?.resource !== "string") return [];
        if (r.kind === "screen") return [{ kind: "screen", resource: r.resource }];
        if (r.kind === "record" && typeof r.id === "string")
          return [
            {
              kind: "record",
              resource: r.resource,
              id: r.id,
              ...(typeof r.title === "string" ? { title: r.title } : {}),
            },
          ];
        return [];
      })
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

function save(items: Recent[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Not kept: the list still works for this visit.
  }
}

interface RecentsState {
  items: Recent[];
  note: (entry: Recent) => void;
  reset: () => void;
}

export const useRecents = create<RecentsState>((set, get) => ({
  items: load(),
  note: (entry) => {
    const { items } = get();
    const head = items[0];
    // Already on top with nothing new to say: no write.
    if (
      head &&
      sameAs(head, entry) &&
      (entry.kind === "screen" || head.kind !== "record" || head.title === entry.title)
    )
      return;
    const next = [entry, ...items.filter((r) => !sameAs(r, entry))].slice(0, MAX_RECENTS);
    set({ items: next });
    save(next);
  },
  reset: () => {
    set({ items: [] });
    try {
      localStorage.removeItem(KEY);
    } catch {
      // nothing kept
    }
  },
}));

/** Note that a screen (a resource's list) was opened. */
export const noteScreen = (resource: string): void =>
  useRecents.getState().note({ kind: "screen", resource });

/** Note that a record was opened, with its name once it is known. */
export const noteRecord = (resource: string, id: string, title?: string): void =>
  useRecents.getState().note({ kind: "record", resource, id, ...(title ? { title } : {}) });
