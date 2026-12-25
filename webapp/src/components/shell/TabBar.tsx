import { UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconLock, IconMenu2 } from "@tabler/icons-react";
import { Link, type ToOptions, useRouterState } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useState } from "react";
import { useCallerGrants } from "@/auth/callerGrants";
import { useT } from "@/lib/i18n";
import { useVisualViewport } from "@/lib/useVisualViewport";
import { useMenuConditions } from "@/menu";
import { type CountHook, countHookOf, countLabel } from "@/shell/counts";
import {
  activeTab,
  TAB_BAR_QUERY,
  type TabBarItem,
  tabBarItems,
  useTabBarHolds,
  visibleTabs,
} from "@/shell/tabBar";
import s from "./tabBar.module.css";

/** The CSS variable the bar sets on the page while it shows: its height, for what floats above it (the toasts). */
export const TAB_BAR_VAR = "--bb-tab-bar";

/** Inputs that raise no on-screen keyboard. */
const KEYLESS = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "file",
  "color",
  "image",
  "hidden",
]);

/** Does focus on `el` raise a phone's keyboard? A text field, a text box or an editable region does. */
export function raisesKeyboard(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.getAttribute("contenteditable") === "true") return true;
  if (el.tagName === "TEXTAREA") return !(el as HTMLTextAreaElement).readOnly;
  if (el.tagName === "INPUT") {
    const input = el as HTMLInputElement;
    return !input.readOnly && !KEYLESS.has((input.type || "text").toLowerCase());
  }
  return false;
}

/** How soon after a press a field losing focus counts as the press's doing. */
const PRESS_WINDOW_MS = 100;
/** How long the bar waits for a press's click before it comes back anyway. */
const CLICK_WAIT_MS = 700;

/**
 * Whether the person is typing: focus is in a field that raises the keyboard, or the visible page has shrunk under
 * one (a keyboard open over a page that kept its focus elsewhere).
 */
function useTyping(enabled: boolean): boolean {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const read = () => setFocused(raisesKeyboard(document.activeElement));
    read();
    // A press that takes focus out of a field (a tap on the form's button) must not bring the bar back under the
    // finger before the press ends: the bar takes room at the foot, the page above it moves up, and the press would
    // end on something else, so its click is lost. After a press the bar waits for that press's click (or a short
    // while, for a press that gives none); otherwise it reads once focus has landed, since focus leaving one field
    // for the next passes through the page body.
    let pressedAt = Number.NEGATIVE_INFINITY;
    const press = () => {
      pressedAt = Date.now();
    };
    let settle: (() => void) | null = null;
    const later = () => {
      if (Date.now() - pressedAt > PRESS_WINDOW_MS) {
        setTimeout(read, 0);
        return;
      }
      if (settle) return;
      const done = () => {
        document.removeEventListener("click", done, true);
        clearTimeout(timer);
        settle = null;
        setTimeout(read, 0);
      };
      const timer = setTimeout(done, CLICK_WAIT_MS);
      settle = done;
      document.addEventListener("click", done, true);
    };
    // Focus landing on a field hides the bar at once; landing on anything else (the pressed button) is a leaving,
    // and waits like one.
    const arrive = () => (raisesKeyboard(document.activeElement) ? read() : later());
    document.addEventListener("focusin", arrive);
    document.addEventListener("focusout", later);
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("mousedown", press, true);
    return () => {
      document.removeEventListener("focusin", arrive);
      document.removeEventListener("focusout", later);
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("mousedown", press, true);
      settle?.();
    };
  }, [enabled]);
  const box = useVisualViewport(enabled);
  const squeezed =
    box !== null && typeof window !== "undefined" && box.height < window.innerHeight * 0.75;
  return enabled && (focused || squeezed);
}

/** A tab's live number: an amber pill, since what it counts is waiting on the person. */
function TabCount({ useCount }: { useCount: CountHook }) {
  const n = useCount();
  if (!n) return null;
  return (
    <span className={s.count} data-tab-count>
      {countLabel(n)}
    </span>
  );
}

function Tab({ item, active }: { item: TabBarItem; active: boolean }) {
  const Icon = item.icon;
  const useCount = countHookOf(item.key);
  const t = useT();
  const locked = item.locked?.() === true;
  const face = (
    <>
      <span className={s.icon}>
        <Icon size={22} stroke={active ? 1.9 : 1.6} />
        {locked ? (
          <span className={s.lock} aria-hidden>
            <IconLock size={9} stroke={2.2} />
          </span>
        ) : useCount ? (
          <TabCount useCount={useCount} />
        ) : null}
      </span>
      <span className={s.label}>{item.label}</span>
    </>
  );
  if (item.onPress)
    return (
      <UnstyledButton className={s.tab} onClick={item.onPress}>
        {face}
      </UnstyledButton>
    );
  return (
    <Link
      to={item.to as ToOptions["to"]}
      className={s.tab}
      data-active={active || undefined}
      data-locked={locked || undefined}
      aria-current={active ? "page" : undefined}
      aria-label={locked ? t("shell.item.locked", { label: item.label }) : undefined}
    >
      {face}
    </Link>
  );
}

/**
 * The phone's bottom tab bar (`shell/tabBar`): the product's tabs and "More", which opens the drawer with the rail
 * and the sidebar. It shows only on a phone held upright (under 640px), sits under the screen rather than over it
 * (so no page loses its foot behind it) and leaves room for the home indicator. It steps aside while the person
 * types, and while a screen holds it away (`useHideTabBar`), such as an open conversation whose composer needs the
 * foot of the screen.
 */
export function TabBar({ onMore }: { onMore: () => void }) {
  const t = useT();
  useMenuConditions(); // a tab's lock follows what the person holds
  const grants = useCallerGrants((st) => st.grants);
  // A tab the caller may not use is not drawn, so its count is never asked either.
  const items = visibleTabs(tabBarItems(), grants);
  const phone = useMediaQuery(TAB_BAR_QUERY, false, { getInitialValueInEffect: false }) ?? false;
  const held = useTabBarHolds((st) => Object.keys(st.holds).length > 0);
  const typing = useTyping(phone && items.length > 0);
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const [element, setElement] = useState<HTMLElement | null>(null);
  const shown = phone && items.length > 0 && !held && !typing;

  // Tell what floats at the foot of the screen (the toasts) how tall the bar is, while it shows.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!shown || !element) {
      root.style.removeProperty(TAB_BAR_VAR);
      return;
    }
    const report = () =>
      root.style.setProperty(TAB_BAR_VAR, `${element.getBoundingClientRect().height}px`);
    report();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(report);
      observer.observe(element);
    }
    return () => {
      observer?.disconnect();
      root.style.removeProperty(TAB_BAR_VAR);
    };
  }, [shown, element]);

  if (!shown) return null;
  const active = activeTab(items, pathname);
  return (
    <nav ref={setElement} className={s.bar} aria-label={t("shell.tabBar.label")} data-tab-bar>
      {items.map((item) => (
        <Tab key={item.key} item={item} active={active?.key === item.key} />
      ))}
      <UnstyledButton
        className={s.tab}
        onClick={onMore}
        aria-haspopup="dialog"
        data-active={active ? undefined : true}
      >
        <span className={s.icon}>
          <IconMenu2 size={22} stroke={1.6} />
        </span>
        <span className={s.label}>{t("shell.tabBar.more")}</span>
      </UnstyledButton>
    </nav>
  );
}
