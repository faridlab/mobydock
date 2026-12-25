import { IconHourglassHigh } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { inStoreZone } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { t as tNow } from "@/lib/i18n/core";
import s from "./desk.module.css";

/**
 * Who holds the next step, and since when.
 *
 * A request that has been sent is somebody else's turn, and the person who
 * sent it is left wondering whether anything is happening. This card answers
 * the three questions that wondering is made of — who has it, how long it has
 * been with them, and what (if anything) the sender can do meanwhile — so
 * nobody has to open the request to find out it is still waiting.
 */
export function WaitCard({
  title,
  sub,
  meta,
  action,
}: {
  /** Who holds the turn: "Waiting on Rina Wati". */
  title: ReactNode;
  /** What is with them and since when. */
  sub?: ReactNode;
  /** A quiet line under it: what happens when they decide. */
  meta?: ReactNode;
  /** One thing the sender can do meanwhile, if there is one. */
  action?: ReactNode;
}) {
  const t = useT();
  return (
    <section className={s.wait} aria-label={t("inputs.desk.waiting")}>
      <span className={s.waitIcon} aria-hidden="true">
        <IconHourglassHigh size={18} stroke={1.6} />
      </span>
      <div className={s.waitBody}>
        <b>{title}</b>
        {sub ? <span>{sub}</span> : null}
        {meta ? <span className={s.waitMeta}>{meta}</span> : null}
      </div>
      {action}
    </section>
  );
}

const DAY_MS = 86_400_000;

/**
 * How long ago a date was, in the words a person uses: "today", "yesterday",
 * "3 days ago". Calendar days, not 24-hour spans, so a request sent last night
 * reads as yesterday this morning. The days are the store's (`setTimezone`), not the browser's. Empty when the date is
 * missing or unreadable.
 */
export function sinceLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "";
  const then = inStoreZone(iso);
  if (!then.isValid()) return "";
  const day = (d: ReturnType<typeof inStoreZone>) => Date.UTC(d.year(), d.month(), d.date());
  const days = Math.round((day(inStoreZone(now)) - day(then)) / DAY_MS);
  // A date ahead of today is a data fault; say nothing rather than "today".
  if (days < 0) return "";
  if (days === 0) return tNow("inputs.since.today");
  if (days === 1) return tNow("inputs.since.yesterday");
  return tNow("inputs.since.daysAgo", { count: days });
}
