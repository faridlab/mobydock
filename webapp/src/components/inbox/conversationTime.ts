import { inStoreZone } from "@/lib/format";
import { t } from "@/lib/i18n/core";

/**
 * When a conversation last moved, short enough for a list row: the time today, "Yesterday", the weekday within the
 * week, else the date (without the year in this year). Read in the store's time zone, in the language in use. A
 * product that words it another way builds its own and gives the row `time` as text.
 */
export function conversationTime(at: string | null | undefined, now: Date = new Date()): string {
  if (!at) return "";
  const day = inStoreZone(at);
  const today = inStoreZone(now).startOf("day");
  const diff = today.diff(day.startOf("day"), "day");
  if (diff <= 0) return day.format("HH:mm");
  if (diff === 1) return t("shared.day.yesterday");
  if (diff < 7) return day.format("ddd");
  return day.format(day.year() === today.year() ? "D MMM" : "D/M/YY");
}
