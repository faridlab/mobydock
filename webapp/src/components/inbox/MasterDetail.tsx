import { ActionIcon, Text } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { useVisualViewport } from "@/lib/useVisualViewport";
import { useHideTabBar } from "@/shell/tabBar";
import { BottomSheet } from "../BottomSheet";
import { useWidth } from "../save/useWidth";
import s from "./masterDetail.module.css";

/** How the frame lays its panes out: one at a time, the list beside the item, or all three side by side. */
export type MasterDetailLayout = "stacked" | "two" | "three";

/** The frame's own width under which it shows one pane at a time, as a phone does. */
export const MASTER_DETAIL_STACK_BELOW = 640;

/** The widths the frame lays out with, in pixels. */
export interface MasterDetailWidths {
  /** The list pane. */
  list: number;
  /** The least the open item keeps beside the list and the side pane. */
  detailMin: number;
  /** The side pane about the open item. */
  context: number;
}

export const MASTER_DETAIL_WIDTHS: MasterDetailWidths = { list: 320, detailMin: 480, context: 300 };

/**
 * The layout for a frame of `width` pixels: one pane at a time under `MASTER_DETAIL_STACK_BELOW`, all three when
 * the side pane fits beside a list and an item of at least `detailMin`, and otherwise the list beside the item
 * with the side pane over the item's edge. A width not measured yet (0) lays out side by side.
 */
export function masterDetailLayout(
  width: number,
  widths: MasterDetailWidths = MASTER_DETAIL_WIDTHS,
): MasterDetailLayout {
  if (width > 0 && width < MASTER_DETAIL_STACK_BELOW) return "stacked";
  if (width >= widths.list + widths.detailMin + widths.context) return "three";
  return "two";
}

interface MasterDetailState {
  layout: MasterDetailLayout;
  /** Whether the side pane is showing. */
  contextOpen: boolean;
  setContextOpen: (open: boolean) => void;
  /** The way back to the list when the item fills the screen; undefined when the list is beside it. */
  back?: () => void;
}

const Ctx = createContext<MasterDetailState>({
  layout: "two",
  contextOpen: false,
  setContextOpen: () => {},
});

/** What the frame around a pane is doing: its layout, the side pane, and the way back on a phone. */
export const useMasterDetail = (): MasterDetailState => useContext(Ctx);

/**
 * A list beside the item chosen from it, with an optional side pane about that item: an inbox (conversations,
 * the thread, the other party), a queue of tickets, a mail client. It fills the screen's content area edge to
 * edge, under the shell's padding, so each pane scrolls on its own (`PaneScroll`).
 *
 * The layout follows the frame's own width, never the window's:
 *
 * - **three** panes when the side pane fits beside the list and an item of `detailMin`;
 * - **two** below that: the side pane, when opened, lies over the item's right edge and closes with Escape or
 *   its close button;
 * - **stacked** under `MASTER_DETAIL_STACK_BELOW` (a phone): the list alone until an item is chosen, then the
 *   item alone in a layer fitted to the visible page, so a field at its foot stays above the on-screen keyboard.
 *   The side pane is then a bottom sheet. `onBack` is the item's way back to the list (`useMasterDetail().back`);
 *   the list stays mounted under the layer, so it keeps its scroll. The phone's tab bar is hidden while the item is
 *   open, so the item's foot is the screen's.
 *
 * Without a chosen item (`detail` null) the item's place shows `empty`. The screen owns which item is chosen
 * (its address, usually) and whether the side pane is open.
 */
export function MasterDetail({
  list,
  detail,
  empty,
  context,
  contextTitle,
  contextOpen,
  onContextOpenChange,
  onBack,
  widths = MASTER_DETAIL_WIDTHS,
}: {
  list: ReactNode;
  detail: ReactNode | null;
  /** The item's place while nothing is chosen, on a wide screen. */
  empty?: ReactNode;
  /** The side pane about the chosen item. */
  context?: ReactNode;
  /** The side pane's title, over it and on its sheet. */
  contextTitle?: string;
  /** Whether the side pane shows; left undefined, it shows where it fits beside the item and waits elsewhere. */
  contextOpen?: boolean;
  onContextOpenChange?: (open: boolean) => void;
  /** Back to the list from an item that fills the screen. */
  onBack?: () => void;
  widths?: MasterDetailWidths;
}) {
  const t = useT();
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const layout = masterDetailLayout(useWidth(element), widths);
  const stacked = layout === "stacked";
  const showing = detail !== null && detail !== undefined;
  const sideOpen = Boolean(context) && (contextOpen ?? layout === "three") && showing;
  const close = () => onContextOpenChange?.(false);
  // The side pane over the item closes with Escape; side by side it stays until it is closed.
  useEscapeKey(close, layout === "two" && sideOpen);
  const box = useVisualViewport(stacked && showing);
  // An item open on a phone fills the screen, its own foot (a composer) at the bottom: the tab bar steps aside.
  useHideTabBar("master-detail", stacked && showing);

  const state = useMemo<MasterDetailState>(
    () => ({
      layout,
      contextOpen: sideOpen,
      setContextOpen: (open) => onContextOpenChange?.(open),
      back: stacked ? onBack : undefined,
    }),
    [layout, sideOpen, onContextOpenChange, stacked, onBack],
  );

  const pane = (
    <aside
      className={layout === "three" ? s.context : s.overlay}
      style={{ width: widths.context }}
      aria-label={contextTitle}
    >
      <div className={s.paneHead}>
        <Text fw={600} fz={14} c="var(--bb-ink)" truncate>
          {contextTitle}
        </Text>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={36}
          radius="xl"
          aria-label={t("shared.pane.close")}
          onClick={close}
        >
          <IconX size={18} stroke={1.6} />
        </ActionIcon>
      </div>
      <div className={s.scroll}>{context}</div>
    </aside>
  );

  return (
    <Ctx.Provider value={state}>
      <div ref={setElement} className={s.frame} data-layout={layout}>
        <section
          className={s.list}
          style={stacked ? undefined : { width: widths.list }}
          data-hidden={stacked && showing ? true : undefined}
        >
          {list}
        </section>
        {stacked ? (
          showing ? (
            <section
              className={s.layer}
              data-layer
              style={
                box
                  ? {
                      ["--bb-vv-top" as string]: `${box.top}px`,
                      ["--bb-vv-height" as string]: `${box.height}px`,
                    }
                  : undefined
              }
            >
              {detail}
            </section>
          ) : null
        ) : (
          <section className={s.detail}>{showing ? detail : empty}</section>
        )}
        {!stacked && sideOpen ? pane : null}
      </div>
      {stacked && context ? (
        <BottomSheet opened={sideOpen} onClose={close} title={contextTitle}>
          {context}
        </BottomSheet>
      ) : null}
    </Ctx.Provider>
  );
}

/** A pane's scrolling body: it takes the room the pane's header and foot leave, and scrolls on its own. */
export function PaneScroll({
  children,
  onScroll,
  scrollRef,
  className,
}: {
  children: ReactNode;
  onScroll?: () => void;
  scrollRef?: (element: HTMLDivElement | null) => void;
  className?: string;
}) {
  return (
    <div
      ref={scrollRef}
      className={className ? `${s.scroll} ${className}` : s.scroll}
      onScroll={onScroll}
    >
      {children}
    </div>
  );
}

/** A pane's header row, 56px tall with a hairline under it: a title on the left, its actions on the right. */
export function PaneHeader({ children }: { children: ReactNode }) {
  return <div className={s.paneHead}>{children}</div>;
}

/** The state of the other end of a thread, as the status line under its name tells it. */
export type PaneStatusTone = "plain" | "live" | "attention" | "danger";

/**
 * A thread header's name with one status line under it: "Online", "Waiting for you · 3 min", "Could not be
 * reached". `tone` gives the line its colour and a dot (`live` green, `attention` amber, `danger` red); `plain`
 * is quiet text with no dot. `lead` goes before the name (a back button, an avatar). Put it first in a
 * `PaneHeader`, with the header's actions after it.
 */
export function PaneTitle({
  title,
  status,
  tone = "plain",
  lead,
}: {
  title: string;
  status?: ReactNode;
  tone?: PaneStatusTone;
  lead?: ReactNode;
}) {
  return (
    <div className={s.title}>
      {lead}
      <div className={s.titleText}>
        <Text fw={600} fz={14} c="var(--bb-ink)" truncate>
          {title}
        </Text>
        {status ? (
          <span className={s.status} data-tone={tone} data-status>
            {tone === "plain" ? null : <i aria-hidden />}
            {status}
          </span>
        ) : null}
      </div>
    </div>
  );
}
