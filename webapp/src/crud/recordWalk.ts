import { create } from "zustand";

/**
 * The list a record screen was opened from, so the screen can step through it:
 * the ids of the page in hand, in the list's order, and the list's name for the
 * pager. Set by the preview's "open in full"; a record opened any other way
 * finds itself outside the walk and shows no pager.
 */
export interface RecordWalk {
  resource: string;
  ids: readonly string[];
  label: string;
}

interface WalkState {
  walk: RecordWalk | null;
  setWalk: (walk: RecordWalk | null) => void;
}

export const useRecordWalk = create<WalkState>((set) => ({
  walk: null,
  setWalk: (walk) => set({ walk }),
}));
