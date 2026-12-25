import { useMediaQuery } from "@mantine/hooks";

/**
 * A device the person works on with a finger: the primary pointer is coarse and nothing hovers. A laptop with a
 * touch screen keeps its mouse as the primary pointer, so it is not this. The same query the upload areas use to
 * ask for a tap instead of a drop.
 */
export const TOUCH_QUERY = "(hover: none) and (pointer: coarse)";

/** Whether the device is a touch one, read now. No media queries (a test, a server) reads as a pointer device. */
export function isTouch(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(TOUCH_QUERY).matches
    : false;
}

/** `isTouch`, kept current while the screen is drawn. */
export function useTouch(): boolean {
  return useMediaQuery(TOUCH_QUERY, false, { getInitialValueInEffect: false }) ?? false;
}
