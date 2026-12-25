import { useMediaQuery } from "@mantine/hooks";
import type { ReactNode } from "react";
import { BottomSheet } from "./BottomSheet";
import { Sheet } from "./Sheet";

/** Below this width a sheet rises from the foot of the screen instead of opening in the middle of it. */
export const SHEET_BELOW = 640;

/**
 * One panel for a small task (editing a row, choosing a record) that suits the screen: a bottom sheet on a phone,
 * a dialog in the middle of a wide screen. `footer` stays in reach at its foot either way. Closed, the content is
 * not mounted, so each opening starts fresh. `children` may be a function of the view, for what differs by size
 * (the first field takes focus only where it will not raise the keyboard).
 */
export function AdaptiveSheet({
  opened,
  onClose,
  title,
  footer,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  footer?: ReactNode;
  children: ReactNode | ((view: { phone: boolean }) => ReactNode);
}) {
  const phone = useMediaQuery(`(max-width: ${SHEET_BELOW - 1}px)`) ?? false;
  const body = typeof children === "function" ? children({ phone }) : children;
  return phone ? (
    <BottomSheet opened={opened} onClose={onClose} title={title} footer={footer}>
      {body}
    </BottomSheet>
  ) : (
    <Sheet opened={opened} onClose={onClose} title={title} size="md" centered footer={footer}>
      {body}
    </Sheet>
  );
}
