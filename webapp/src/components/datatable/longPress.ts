import type { MouseEvent, PointerEvent } from "react";
import { useCallback, useEffect, useRef } from "react";

/** How long a finger rests on a phone row before the list goes into selection mode. */
export const LONG_PRESS_MS = 500;
/** How far a finger may drift while resting before it counts as a scroll or a swipe, not a press. */
const SLOP_PX = 10;
/** The light tick a phone gives when the press lands, in milliseconds of vibration. */
const HAPTIC_MS = 12;

/** Whether the press began on a control of its own (a button, a link, a tick box), which keeps its own meaning. */
type IsOwnControl = (target: EventTarget | null) => boolean;

/**
 * Long press on a row: resting a finger (or pen) on it for `LONG_PRESS_MS` without moving calls `onPress` with the
 * row's id, once, with a light haptic tick where the phone has one (`navigator.vibrate`). The click that follows
 * the release is swallowed, so the row does not also open. A mouse never long-presses: a desktop has tick boxes.
 *
 * `bind(id)` gives the handlers for one row's element. One press is tracked at a time, which is all a screen can
 * hold.
 */
export function useLongPress(onPress: (id: string) => void, isOwnControl: IsOwnControl) {
  const state = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    x: number;
    y: number;
    fired: boolean;
  }>({ timer: null, x: 0, y: 0, fired: false });
  const latest = useRef(onPress);
  latest.current = onPress;

  const cancel = useCallback(() => {
    if (state.current.timer) clearTimeout(state.current.timer);
    state.current.timer = null;
  }, []);
  // A row that goes away mid-press must not fire afterwards.
  useEffect(() => cancel, [cancel]);

  const bind = useCallback(
    (id: string) => ({
      onPointerDown: (e: PointerEvent) => {
        // A press that fired and was never released as a click must not swallow the next, unrelated tap.
        state.current.fired = false;
        if (e.pointerType === "mouse" || isOwnControl(e.target)) return;
        cancel();
        state.current.x = e.clientX;
        state.current.y = e.clientY;
        state.current.timer = setTimeout(() => {
          state.current.timer = null;
          state.current.fired = true;
          if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            navigator.vibrate(HAPTIC_MS);
          }
          latest.current(id);
        }, LONG_PRESS_MS);
      },
      onPointerMove: (e: PointerEvent) => {
        if (!state.current.timer) return;
        if (
          Math.abs(e.clientX - state.current.x) > SLOP_PX ||
          Math.abs(e.clientY - state.current.y) > SLOP_PX
        )
          cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      // The release of a press that fired is not a tap: the row must not also open or toggle.
      onClickCapture: (e: MouseEvent) => {
        if (!state.current.fired) return;
        state.current.fired = false;
        e.stopPropagation();
        e.preventDefault();
      },
      // A touch screen offers its own menu after a long press; the list's selection replaces it.
      onContextMenu: (e: MouseEvent) => {
        if (state.current.fired) e.preventDefault();
      },
    }),
    [cancel, isOwnControl],
  );
  return bind;
}
