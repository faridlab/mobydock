import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { isAtEnd, isEarlierPage, onNewItems } from "./thread";

/**
 * Keeps a thread at its newest item while the reader is there, and leaves them be while they read further up:
 *
 * - the first load, and each new item while the reader is at the end (or one of their own), scrolls to the end;
 * - new items that arrive while the reader is up the thread are counted in `unseen` instead, for a "new
 *   messages" pill (`JumpPill`) whose press calls `jump`;
 * - content that grows on its own at the end (a picture loading) keeps the end in view.
 *
 * - with `newestKey` (the id of the newest item), earlier items added at the top (an older page) keep the
 *   reader's place instead of counting as new.
 *
 * Give `ref` to the scrolling element and `onScroll` to its scroll event. Key the thread by what it shows, so a
 * new conversation starts at its own end.
 */
export function useStickToBottom(count: number, ownNewest = false, newestKey?: string) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const atEnd = useRef(true);
  const seen = useRef(0);
  const newest = useRef<string | undefined>(undefined);
  // How tall the content was when last measured, so earlier items added above can be scrolled past.
  const height = useRef(0);
  const [unseen, setUnseen] = useState(0);

  const onScroll = useCallback(() => {
    if (!element) return;
    atEnd.current = isAtEnd(element);
    height.current = element.scrollHeight;
    if (atEnd.current) setUnseen(0);
  }, [element]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reacts to the count, the newest item and the element only
  useLayoutEffect(() => {
    if (!element) return;
    const before = seen.current;
    const newestBefore = newest.current;
    seen.current = count;
    newest.current = newestKey;
    if (isEarlierPage(before, count, newestBefore, newestKey)) {
      // An older page went in above what the reader sees: move down by what it added, so nothing jumps.
      element.scrollTop += element.scrollHeight - height.current;
      height.current = element.scrollHeight;
      return;
    }
    const next = onNewItems(before, count, atEnd.current, unseen, ownNewest);
    if (next.follow) {
      element.scrollTop = element.scrollHeight;
      atEnd.current = true;
    }
    setUnseen(next.unseen);
    height.current = element.scrollHeight;
  }, [count, newestKey, element]);

  // A picture that loads after the jump makes the thread taller: stay at the end if the reader was there.
  useLayoutEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const content = element.firstElementChild;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      if (atEnd.current) element.scrollTop = element.scrollHeight;
      height.current = element.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [element]);

  const jump = useCallback(() => {
    if (!element) return;
    atEnd.current = true;
    setUnseen(0);
    if (typeof element.scrollTo === "function")
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
    else element.scrollTop = element.scrollHeight;
  }, [element]);

  return { ref: setElement, onScroll, unseen, jump };
}
