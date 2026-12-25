import { VisuallyHidden } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconCheck } from "@tabler/icons-react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { PHONE_QUERY } from "../page/StickyActionBar";
import { PagedSectionsContext } from "./pagedSections";
import { useSaveScope } from "./SaveScope";
import type { IndexItem } from "./saveStore";
import s from "./settings.module.css";

/** How far below the top of the scroll area a heading must reach to count as the one being read. */
const READING_LINE = 120;

/** After a click, the scroll it starts does not move the mark through the sections in between. */
const CLICK_LOCK_MS = 800;

/**
 * The sections of a long editor, each with how complete it is: ✓ done, an amber dot with the count of required
 * values missing, a hollow dot for an optional section left empty, a red dot for one whose save failed, and a
 * small grey dash for a section that does not say (nothing in it reports `completeness`). A click
 * scrolls to the section; the section being read is marked as the page scrolls.
 *
 * `list` is a sticky side column; `chips` (the default on a phone) is a sticky row of chips that scrolls
 * sideways. In a paged editor (`IndexedSections paged`) a click shows that section instead of scrolling to it. The sections come from the `SaveScope` it sits in: each `SettingsSection`, and any element marked
 * with `useSectionAnchor`; their marks come from what their savers report.
 */
export function SectionIndex({ mode }: { mode?: "list" | "chips" }) {
  const t = useT();
  const { index } = useSaveScope();
  const phone = useMediaQuery(PHONE_QUERY, false, { getInitialValueInEffect: false });
  const shape = mode ?? (phone ? "chips" : "list");
  const [nav, setNav] = useState<HTMLElement | null>(null);
  const paged = useContext(PagedSectionsContext);
  const [read, choose] = useCurrentSection(index, nav);
  // A paged editor shows one section; that one is the current one, whatever the scroll says.
  const current = paged ? paged.current : read;
  const done = index.filter((x) => x.state === "done").length;
  // The progress counts the sections that say how complete they are; a neutral one is not behind.
  const tracked = index.filter((x) => x.state !== "neutral").length;

  // In the chip row, keep the current chip in view as the page scrolls.
  useEffect(() => {
    if (shape !== "chips" || !nav || !current) return;
    const row = nav.querySelector<HTMLElement>("ol");
    const chip = [...nav.querySelectorAll<HTMLElement>("[data-index-item]")].find(
      (el) => el.dataset.indexItem === current,
    );
    if (row && chip && typeof row.scrollTo === "function") {
      row.scrollTo({ left: Math.max(0, chip.offsetLeft - 16), behavior: "smooth" });
    }
  }, [shape, nav, current]);

  if (index.length === 0) return null;

  const go = (item: IndexItem) => {
    choose(item.id);
    if (paged) {
      paged.select(item.id);
      // The section is hidden until the choice renders; then bring it to the top of the page.
      requestAnimationFrame(() => {
        item.element?.scrollIntoView({ behavior: "auto", block: "start" });
        item.element?.focus({ preventScroll: true });
      });
      return;
    }
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    item.element?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    item.element?.focus({ preventScroll: true });
  };

  return (
    <nav
      ref={setNav}
      aria-label={t("shared.index.label")}
      className={s.index}
      data-mode={shape}
      // No section has a state to show: no marks, and the chips wrap rather than run off the screen.
      data-wrap={tracked === 0 || undefined}
    >
      {shape === "list" && tracked > 0 ? (
        <p className={s.indexProgress}>{t("shared.index.progress", { done, count: tracked })}</p>
      ) : null}
      <ol className={s.indexList}>
        {index.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={s.indexItem}
              data-index-item={item.id}
              data-state={item.state}
              aria-current={item.id === current ? "location" : undefined}
              onClick={() => go(item)}
            >
              {tracked > 0 ? <Mark item={item} /> : null}
              <span className={s.indexLabel}>{item.label}</span>
              {item.state === "missing" ? (
                <span className={s.indexCount}>
                  {t("shared.index.missing", { count: item.missing })}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Mark({ item }: { item: IndexItem }) {
  const t = useT();
  if (item.state === "done") {
    return (
      <span className={s.mark} data-mark="done">
        <IconCheck size={13} stroke={2.4} aria-hidden />
        <VisuallyHidden>{t("shared.index.done")}</VisuallyHidden>
      </span>
    );
  }
  if (item.state === "missing") return <span className={s.mark} data-mark="missing" aria-hidden />;
  return (
    <span className={s.mark} data-mark={item.state}>
      <VisuallyHidden>
        {item.state === "error"
          ? t("shared.index.error")
          : item.state === "neutral"
            ? t("shared.index.neutral")
            : t("shared.index.empty")}
      </VisuallyHidden>
    </span>
  );
}

/** The scroll area an element moves in: its nearest scrolling ancestor, or the window. */
function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (let p = element.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/**
 * The section being read: the last one whose top has passed the reading line near the top of the scroll area,
 * or the last section once the page is scrolled to its end, however short that section is.
 */
function useCurrentSection(
  items: readonly IndexItem[],
  nav: HTMLElement | null,
): [string | null, (id: string) => void] {
  const [current, setCurrent] = useState<string | null>(null);
  const lockedUntil = useRef(0);

  useEffect(() => {
    if (!nav || items.length === 0) return;
    const scroller = scrollParentOf(nav);
    const target: HTMLElement | Window = scroller ?? window;
    const measure = () => {
      if (Date.now() < lockedUntil.current) return;
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      let id = items[0].id;
      for (const item of items) {
        if (item.element && item.element.getBoundingClientRect().top <= top + READING_LINE) {
          id = item.id;
        }
      }
      const box = scroller ?? document.scrollingElement;
      if (
        box &&
        box.scrollHeight > box.clientHeight &&
        box.scrollTop + box.clientHeight >= box.scrollHeight - 2
      ) {
        id = items[items.length - 1].id;
      }
      setCurrent(id);
    };
    measure();
    target.addEventListener("scroll", measure, { passive: true });
    return () => target.removeEventListener("scroll", measure);
  }, [nav, items]);

  const choose = useCallback((id: string) => {
    lockedUntil.current = Date.now() + CLICK_LOCK_MS;
    setCurrent(id);
  }, []);

  return [current, choose];
}
