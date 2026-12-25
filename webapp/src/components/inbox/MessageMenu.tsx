import { Popover } from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useState } from "react";
import { useLongPress } from "@/components/datatable/longPress";
import { useT } from "@/lib/i18n";
import s from "./thread.module.css";

/** One thing a person can do to a message, as a row of its menu. The screen words it and decides what it does. */
export interface MessageMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Runs when the row is pressed; the menu closes first. */
  onSelect: () => void;
  /** Draws the row in the warning colour (a destructive or reporting move). */
  danger?: boolean;
  disabled?: boolean;
}

/** One reaction the reader can give: the word for it (also its accessible name) and the glyph the screen draws. */
export interface ReactionOption {
  id: string;
  label: string;
  glyph: ReactNode;
}

/** A reaction under a message: who gave it is only counted. `mine` is true when the reader's own is among them. */
export interface ReactionPillData extends ReactionOption {
  count: number;
  mine: boolean;
}

/** The row of reactions at the top of a message menu. */
export interface MessageReactionBar {
  options: readonly ReactionOption[];
  /** The id of the reader's own reaction to this message, if any: drawn pressed (`aria-pressed`). */
  mine?: string | null;
  /** Called with the pressed reaction's id; the menu closes after it. The screen decides add, change or remove. */
  onReact: (id: string) => void;
  /** Names the row for assistive technology. Defaults to the catalogue's "Reactions". */
  label?: string;
}

/**
 * The menu of one message (`Bubble`'s `menu` prop). It opens by right click, a long press on touch, Shift+F10 or
 * the Menu key on the message, or the "⋯" button beside the bubble, which shows on hover and keyboard focus and
 * is left out on a device that cannot hover. It is a popover that flips to stay on screen, keeps focus inside
 * while it is open, and closes on Escape or after a row's action, returning focus to where it was.
 *
 * What it holds is the screen's: an optional `preview` line, an optional reaction bar, and the item rows. With
 * neither reactions nor items there is nothing to open, and the bubble draws as if it had no menu.
 */
export interface BubbleMenu {
  items?: readonly MessageMenuItem[];
  reactions?: MessageReactionBar;
  /** Stands at the top of the menu: a short excerpt of the message, say. */
  preview?: ReactNode;
  /** Controlled open state. Leave both out and the menu keeps its own. */
  opened?: boolean;
  onOpenChange?: (opened: boolean) => void;
  /** Names the menu and its "⋯" button. Defaults to the catalogue's "Message actions". */
  label?: string;
}

/** Whether a menu has anything to show. */
export function menuHasContent(menu: BubbleMenu | undefined): menu is BubbleMenu {
  return Boolean(
    menu && ((menu.items?.length ?? 0) > 0 || (menu.reactions?.options.length ?? 0) > 0),
  );
}

/** The reactions under a message's text: glyph and count, a press toggles the reader's own. Nothing when empty. */
export function ReactionPills({
  reactions,
  onToggle,
  label,
}: {
  reactions: readonly ReactionPillData[];
  onToggle?: (id: string) => void;
  /** The accessible name of a pill. Defaults to the catalogue's "{reaction}, {count} people". */
  label?: (reaction: ReactionPillData) => string;
}) {
  const t = useT();
  if (reactions.length === 0) return null;
  return (
    <div className={s.pills} data-reactions>
      {reactions.map((r) => (
        <button
          key={r.id}
          type="button"
          className={s.pill}
          aria-pressed={r.mine}
          aria-label={
            label
              ? label(r)
              : t("shared.thread.reactionPill", { reaction: r.label, count: r.count })
          }
          disabled={!onToggle}
          onClick={() => onToggle?.(r.id)}
        >
          <span className={s.pillGlyph} aria-hidden>
            {r.glyph}
          </span>
          <span aria-hidden>{r.count}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The frame a menu puts around a message: the gestures that open it, the popover, and the "⋯" button, which it
 * hands to `children` so the bubble can draw it beside itself.
 */
export function MessageMenuFrame({
  side,
  menu,
  children,
}: {
  side: "start" | "end";
  menu: BubbleMenu;
  children: (trigger: ReactNode) => ReactNode;
}) {
  const t = useT();
  const [own, setOwn] = useState(false);
  const opened = menu.opened ?? own;
  const setOpened = (next: boolean) => {
    setOwn(next);
    menu.onOpenChange?.(next);
  };
  const name = menu.label ?? t("shared.thread.messageMenu");
  const bind = useLongPress(
    () => setOpened(true),
    (target) => target instanceof Element && target.closest("button, a") !== null,
  );
  const { onContextMenu: pressContextMenu, ...press } = bind("message");
  // The menu is portalled, yet its events still bubble to this frame: only the message's own count here.
  const inside = (event: { currentTarget: Element; target: EventTarget }) =>
    event.target instanceof Node && event.currentTarget.contains(event.target);

  const openByMouse = (event: MouseEvent<HTMLDivElement>) => {
    if (!inside(event)) return;
    // The long press's own release also asks for a context menu; the press has opened it already.
    pressContextMenu(event);
    event.preventDefault();
    setOpened(true);
  };
  const openByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!inside(event)) return;
    if ((event.shiftKey && event.key === "F10") || event.key === "ContextMenu") {
      event.preventDefault();
      setOpened(true);
    }
  };

  const trigger = (
    <button
      type="button"
      className={s.more}
      aria-label={name}
      aria-haspopup="dialog"
      aria-expanded={opened}
      data-more
      onClick={() => setOpened(!opened)}
    >
      <IconDots size={16} stroke={1.8} aria-hidden />
    </button>
  );
  const bar = menu.reactions;
  const items = menu.items ?? [];
  const choose = (run: () => void) => {
    setOpened(false);
    run();
  };

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position={side === "end" ? "bottom-end" : "bottom-start"}
      withinPortal
      trapFocus
      returnFocus
      // Mantine would name the dialog by its target, which is the whole message; the menu has a name of its own.
      withRoles={false}
      shadow="md"
    >
      <Popover.Target>
        {/* The frame answers the pointer's and keyboard's ways to a message menu; the "⋯" button is the visible
            way in, so the frame itself needs no role. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the context-menu gestures live on the frame; the button inside is the labelled control */}
        <div
          className={s.frame}
          data-side={side}
          data-message-menu
          onContextMenu={openByMouse}
          onKeyDown={openByKey}
          {...press}
        >
          {children(trigger)}
        </div>
      </Popover.Target>
      <Popover.Dropdown role="dialog" aria-label={name} tabIndex={-1}>
        <div className={s.menu} data-menu>
          {menu.preview ? <div className={s.menuPreview}>{menu.preview}</div> : null}
          {bar && bar.options.length > 0 ? (
            <div
              className={s.menuReactions}
              role="toolbar"
              aria-label={bar.label ?? t("shared.thread.reactions")}
            >
              {bar.options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={s.menuReaction}
                  aria-pressed={bar.mine === o.id}
                  aria-label={o.label}
                  title={o.label}
                  onClick={() => choose(() => bar.onReact(o.id))}
                >
                  {o.glyph}
                </button>
              ))}
            </div>
          ) : null}
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={s.menuItem}
              data-danger={item.danger || undefined}
              disabled={item.disabled}
              onClick={() => choose(item.onSelect)}
            >
              {item.icon ? (
                <span className={s.menuItemIcon} aria-hidden>
                  {item.icon}
                </span>
              ) : null}
              {item.label}
            </button>
          ))}
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
