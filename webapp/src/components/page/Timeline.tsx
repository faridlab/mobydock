import { VisuallyHidden } from "@mantine/core";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import type { Tone } from "../theme/tone";
import s from "./parts.module.css";

/** Where an entry stands in the story: behind us, now, ahead, taken back, or not loaded. */
export type TimelineState = "done" | "current" | "upcoming" | "undone" | "gap";

export interface TimelineEntry {
  key: string;
  title: ReactNode;
  /** When it happened, under the title. An estimate reads the same ("About 21 Nov"). */
  at?: ReactNode;
  /** A machine-readable time; with it, `at` is drawn in a `<time>` element. */
  dateTime?: string;
  /** Who did it, before the time: "Alex Morgan", "Carrier, 10:42". */
  actor?: ReactNode;
  /** A line more: a reason. */
  note?: ReactNode;
  /** The dot's colour, in the status language; the newest entry is drawn dark when it has none. */
  tone?: Tone;
  /**
   * Where the entry stands. Left out, the entry is drawn as ever. Set, the dot takes the state's form (a hollow
   * dot for what is ahead, a ring for what was taken back, a dashed one for a part that did not load), the title
   * is read with the state's word, and `current` carries `aria-current="step"`.
   */
  state?: TimelineState;
  /** With `current`: whose move it is. `self` pulses (the reader's own), `other` is a ring (waiting on someone else). */
  turn?: "self" | "other";
  /** An amount at the end of the title's line, joined to it by a dotted leader. Already written as text. */
  amount?: ReactNode;
  /** A pill or tag under the entry (a `StatusPill`). */
  badge?: ReactNode;
}

/** A separator between entries: a day, a part ("Upcoming"), or the line for now. */
export interface TimelineDivider {
  key: string;
  divider: ReactNode;
  /** Draws the separator as the "now" line, in the accent colour. */
  now?: boolean;
}

export type TimelineItem = TimelineEntry | TimelineDivider;

/**
 * Puts a separator before each run of entries that share a group: a day, a month, a stage. `groupOf` answers
 * the group's name for an entry, or `null` for none; the first entry of every run gets its separator, and
 * `keyOf` makes the separator's key unique. Entries are not sorted or moved: the screen's order stands.
 */
export function groupTimeline(
  entries: readonly TimelineEntry[],
  groupOf: (entry: TimelineEntry) => string | null,
  keyOf: (group: string) => string = (group) => `group:${group}`,
): TimelineItem[] {
  const out: TimelineItem[] = [];
  let last: string | null | undefined;
  for (const entry of entries) {
    const group = groupOf(entry);
    if (group !== null && group !== last) out.push({ key: keyOf(group), divider: group });
    last = group;
    out.push(entry);
  }
  return out;
}

const isDivider = (item: TimelineItem): item is TimelineDivider => "divider" in item;

const WORD = {
  done: "shared.timeline.done",
  current: "shared.timeline.current",
  upcoming: "shared.timeline.upcoming",
  undone: "shared.timeline.undone",
  gap: "shared.timeline.gap",
} as const;

/**
 * What happened to a record, as a thread of dots: newest first, in the order given (the screen sorts). Each
 * entry is a title, its time, who did it and an optional note, amount and tag. Named by `label` for assistive
 * technology.
 *
 * Everything past `entries` and `label` is optional and changes nothing until used: entries may carry a
 * `state` (what is ahead is hollow, now is ringed or pulsing), an `amount`, a `badge`; `groupTimeline` or a
 * `divider` item breaks the list into days or stages; `connector="dotted"` draws the thread as dots; `loading`
 * hollows every dot while the history is read.
 */
export function Timeline({
  entries,
  label,
  connector = "solid",
  loading = false,
}: {
  entries: TimelineItem[];
  label: string;
  connector?: "solid" | "dotted";
  loading?: boolean;
}) {
  const t = useT();
  return (
    <ol
      className={s.timeline}
      aria-label={label}
      aria-busy={loading || undefined}
      data-connector={connector === "dotted" ? "dotted" : undefined}
      data-loading={loading || undefined}
    >
      {entries.map((entry) => {
        if (isDivider(entry)) {
          return (
            <li key={entry.key} className={s.divider} data-now={entry.now || undefined}>
              <span>{entry.divider}</span>
            </li>
          );
        }
        return (
          <li
            key={entry.key}
            className={s.entry}
            data-tone={entry.tone && entry.tone !== "neutral" ? entry.tone : undefined}
            data-state={entry.state}
            data-turn={entry.state === "current" ? entry.turn : undefined}
            aria-current={entry.state === "current" ? "step" : undefined}
          >
            <span className={s.entryDot} aria-hidden />
            <div>
              {entry.amount ? (
                <div className={s.entryHead}>
                  <p className={s.entryTitle}>
                    {entry.state ? <VisuallyHidden>{t(WORD[entry.state])}: </VisuallyHidden> : null}
                    {entry.title}
                  </p>
                  <span className={s.entryLeader} aria-hidden />
                  <span className={s.entryAmount}>{entry.amount}</span>
                </div>
              ) : (
                <p className={s.entryTitle}>
                  {entry.state ? <VisuallyHidden>{t(WORD[entry.state])}: </VisuallyHidden> : null}
                  {entry.title}
                </p>
              )}
              {entry.at || entry.actor ? (
                <p className={s.entryAt}>
                  {entry.actor ? <span className={s.entryActor}>{entry.actor}</span> : null}
                  {entry.actor && entry.at ? <span aria-hidden> · </span> : null}
                  {entry.at && entry.dateTime ? (
                    <time dateTime={entry.dateTime}>{entry.at}</time>
                  ) : (
                    entry.at
                  )}
                </p>
              ) : null}
              {entry.note ? <p className={s.entryNote}>{entry.note}</p> : null}
              {entry.badge ? <div className={s.entryBadge}>{entry.badge}</div> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
