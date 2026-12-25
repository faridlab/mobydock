import { useMediaQuery } from "@mantine/hooks";
import { useState } from "react";
import { useWidth } from "../save/useWidth";

/** Under this width (of the table's own room, not the window's) each row stacks into a card of labelled fields. */
export const STACK_BELOW = 640;

/** The least a column without a width in px is drawn at: a name still reads, wrapped, beside a small picture. */
const FLEXIBLE_COLUMN = 120;

/** The room a table with these column widths needs before its columns run into each other. */
export function tableRoom(widths: readonly (string | number | undefined)[]): number {
  return widths.reduce<number>((room, width) => {
    const px = typeof width === "number" ? width : Number(/^([\d.]+)px$/.exec(width ?? "")?.[1]);
    return room + (px > 0 ? px : FLEXIBLE_COLUMN);
  }, 0);
}

/** The height of a control in the table (desktop) and in a stacked card (a thumb: 44px). */
export const CONTROL_HEIGHT = { table: 32, stacked: 44 } as const;

/**
 * Whether the part drawn into the returned `ref` has room only for the stacked form. The part's own width
 * decides once it is measured; before that (or where nothing is laid out) the window's width does, so a phone
 * never sees the wide table first. `room` is what the wide form needs, where that is more than `STACK_BELOW`.
 */
export function useStacked(room = 0): {
  ref: (element: HTMLElement | null) => void;
  stacked: boolean;
} {
  const [element, ref] = useState<HTMLElement | null>(null);
  const width = useWidth(element);
  const phoneScreen = useMediaQuery(`(max-width: ${STACK_BELOW - 1}px)`) ?? false;
  return { ref, stacked: width > 0 ? width < Math.max(STACK_BELOW, room) : phoneScreen };
}
