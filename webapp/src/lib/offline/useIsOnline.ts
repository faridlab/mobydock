import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => onlineManager.subscribe(cb);
const getSnapshot = () => onlineManager.isOnline();

/**
 * Reactive online/offline state, sourced from TanStack Query's `onlineManager`
 * — the SAME signal that pauses/resumes queries, so the UI (banner, disabled
 * affordances) can never disagree with what the data layer is doing. v5 wires
 * the `window` online/offline listeners automatically; nothing to set up.
 */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
