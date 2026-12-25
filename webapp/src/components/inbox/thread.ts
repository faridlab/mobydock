import { inStoreZone } from "@/lib/format";
import { t } from "@/lib/i18n/core";

/** The day an instant falls on in the store's zone, as "YYYY-MM-DD": the key a thread groups its items by. */
export const dayKey = (at: string | Date): string => inStoreZone(at).format("YYYY-MM-DD");

/**
 * A day as a thread's divider names it: "Today", "Yesterday", "13 Nov" within this year, "13 Nov 2025" before
 * it. Read in the store's zone and the interface's language.
 */
export function dayLabel(at: string | Date, now: Date = new Date()): string {
  const day = inStoreZone(at).startOf("day");
  const today = inStoreZone(now).startOf("day");
  const diff = today.diff(day, "day");
  if (diff === 0) return t("shared.day.today");
  if (diff === 1) return t("shared.day.yesterday");
  return day.format(day.year() === today.year() ? "D MMM" : "D MMM YYYY");
}

/** A run of a thread's items that fall on one day, oldest first as given. */
export interface DayGroup<T> {
  key: string;
  label: string;
  items: T[];
}

/** A thread's items (oldest first) split into days, each named for its divider. */
export function groupByDay<T>(
  items: readonly T[],
  at: (item: T) => string,
  now: Date = new Date(),
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const when = at(item);
    const key = dayKey(when);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(when, now), items: [item] });
  }
  return groups;
}

/** How close to its end, in pixels, a scrolled thread still counts as read to the end. */
export const AT_END_SLACK = 48;

/** Whether a scroll area shows its end, within `slack` pixels. */
export function isAtEnd(
  el: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">,
  slack = AT_END_SLACK,
): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= slack;
}

/**
 * What a thread does when its item count changes from `before` to `after`: follow the new items down when the
 * reader was at the end (or the newest is their own), or else count them as unseen until the reader comes down.
 * The first load always goes to the end.
 */
export function onNewItems(
  before: number,
  after: number,
  wasAtEnd: boolean,
  unseen: number,
  ownNewest = false,
): { follow: boolean; unseen: number } {
  if (after <= before) return { follow: false, unseen: after < before ? 0 : unseen };
  if (before === 0 || wasAtEnd || ownNewest) return { follow: true, unseen: 0 };
  return { follow: false, unseen: unseen + (after - before) };
}

/**
 * Whether a change of a thread's items from `before` to `after` added earlier items at its top (an older page
 * loaded) rather than new ones at its end: there are more items, and the newest is still the one it was. The
 * thread then keeps the reader where they were, and the earlier items are not "new messages".
 */
export function isEarlierPage(
  before: number,
  after: number,
  newestBefore: string | undefined,
  newestAfter: string | undefined,
): boolean {
  return (
    before > 0 &&
    after > before &&
    newestBefore !== undefined &&
    newestAfter !== undefined &&
    newestBefore === newestAfter
  );
}

/** How close to its top, in pixels, a thread asks for its earlier items. */
export const AT_START_SLACK = 80;
