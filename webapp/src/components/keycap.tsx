import { Kbd, type KbdProps } from "@mantine/core";
import type { ReactNode } from "react";
import { isTouch } from "@/lib/touch";

/**
 * A keyboard hint: the key as a small chip, for a button's `rightSection` or a line of shortcuts. A touch screen
 * has no keys to press, so there it is nothing at all (`undefined`, which a button leaves out with its section)
 * rather than a chip that points at a keyboard the person does not have.
 *
 * Read when the screen is drawn: a dialog opened from a function (`openConfirm`) has no component to follow a
 * media query from, and a device does not change kind while a dialog is open.
 */
export function keycap(label: ReactNode, props?: KbdProps): ReactNode {
  return isTouch() ? undefined : <Kbd {...props}>{label}</Kbd>;
}
