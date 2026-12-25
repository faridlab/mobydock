import { Drawer, Stack } from "@mantine/core";
import type { ReactNode } from "react";
import s from "./bottomSheet.module.css";

/**
 * A sheet that rises from the bottom of a phone screen: a list's sort and filters, or what sits beside a record
 * on a wide screen (the facts about a conversation's other party). It is as tall as what it holds, never above 85%
 * of the screen, scrolls inside when there is more, and carries a grab handle on its rounded top edge. `footer`
 * stays in reach at its foot.
 */
export function BottomSheet({
  opened,
  onClose,
  title,
  footer,
  children,
  gap = 16,
}: {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** The space between what the sheet holds, in pixels. */
  gap?: number;
}) {
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="bottom"
      title={title}
      radius="var(--bb-r-sheet) var(--bb-r-sheet) 0 0"
      classNames={{ content: s.sheet, header: s.sheetHeader, body: s.sheetBody }}
    >
      <Stack gap={gap} pb={footer ? 0 : 8}>
        {children}
      </Stack>
      {footer ? <div className={s.sheetFoot}>{footer}</div> : null}
    </Drawer>
  );
}
