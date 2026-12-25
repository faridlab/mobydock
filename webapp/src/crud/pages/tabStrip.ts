/**
 * Brings the active tab of a sideways-scrolling tab strip fully into view, centred when there is room. A phone
 * shows only a few tabs at a time; picking one that sits half behind the edge leaves it half hidden, so the strip
 * scrolls to it. Only the strip itself moves, never the page around it (unlike `scrollIntoView`).
 */
export function keepActiveTabInView(strip: HTMLElement | null): void {
  const tab = strip?.querySelector<HTMLElement>('[role="tab"][data-active]');
  if (!strip || !tab) return;
  const room = strip.scrollWidth - strip.clientWidth;
  if (room <= 0) return;
  const stripBox = strip.getBoundingClientRect();
  const tabBox = tab.getBoundingClientRect();
  if (tabBox.left >= stripBox.left && tabBox.right <= stripBox.right) return;
  const centred =
    strip.scrollLeft + (tabBox.left + tabBox.width / 2) - (stripBox.left + stripBox.width / 2);
  strip.scrollLeft = Math.min(Math.max(centred, 0), room);
}
