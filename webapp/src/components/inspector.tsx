import { Drawer } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";

/** Below this the shell is drawn edge to edge and the record opens as a drawer. */
const INSPECTOR_QUERY = "(min-width: 1024px)";

/** The shell's right-hand column, when it has one (the app shell). */
export const InspectorSlot = createContext<HTMLElement | null>(null);

/**
 * A record read over the page's right edge, in the card the shell keeps there:
 * full height, standing still while the list scrolls, the way an issue opens
 * over a board. It floats rather than taking a column, so the page under it
 * keeps its width, and it has no backdrop, so the list stays in reach. One is
 * open at a time. Below the shell's narrow width, or outside the shell, the
 * same content opens as a drawer.
 */
export function Inspector({
  opened,
  onClose,
  label,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  /** Names the column (or drawer) for assistive tech. */
  label: string;
  children: ReactNode;
}) {
  const slot = useContext(InspectorSlot);
  const wide = useMediaQuery(INSPECTOR_QUERY) ?? true;
  if (!slot || !wide) {
    return (
      <Drawer
        opened={opened}
        onClose={onClose}
        position="right"
        size={460}
        withCloseButton={false}
        padding={0}
        aria-label={label}
      >
        {children}
      </Drawer>
    );
  }
  if (!opened) return null;
  return createPortal(
    <section aria-label={label} className="bb-inspector-sheet">
      {children}
    </section>,
    slot,
  );
}
