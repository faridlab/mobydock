import type { ReactNode } from "react";
import { productToneOf, type Tone, toneOf } from "../theme/tone";
import s from "./desk.module.css";

/** The five tones a desk colours a state in. */
export type DeskTone = "neutral" | "good" | "warn" | "crit" | "accent";

/**
 * The small bordered status chip: a wash, a matching edge, the tone as text.
 * A chip is a reading, never a control — anything clickable is a button or a
 * filter pill instead, so the two never look alike.
 */
export function ToneChip({ tone = "neutral", children }: { tone?: DeskTone; children: ReactNode }) {
  return (
    <span className={s.chip} data-tone={tone}>
      {children}
    </span>
  );
}

/** The desk's tone for each of the shared status tones. */
const DESK_TONE: Record<Tone, DeskTone> = {
  good: "good",
  info: "accent",
  warn: "warn",
  bad: "crit",
  neutral: "neutral",
  purple: "accent",
  orange: "warn",
};

/**
 * The states a desk has always drawn in a tone other than the shared one, by stored value. The shared table reads
 * "posted" as info and "overdue" as bad for a list pill; a desk keeps its own reading of these, so moving the
 * desk onto the shared table does not recolour a calendar or a board.
 */
const DESK_OVERRIDE: Record<string, DeskTone> = {
  posted: "good",
  pending: "accent",
  scheduled: "accent",
  overdue: "warn",
  draft: "neutral",
  closed: "neutral",
  low: "neutral",
};

/**
 * A state's tone on a desk, read off its stored value (`in_progress`, `sent_back`) from the one table every list,
 * board and pill colours by (`toneOf`), so a desk and a list draw a state alike and a tone a product set for it
 * (`setStatusTones`) shows here too. The few states in `DESK_OVERRIDE` keep the desk's own tone unless a product
 * set one.
 */
export function toneOfState(value: string | null | undefined, resource?: string): DeskTone {
  const set = productToneOf(value, resource);
  if (set) return DESK_TONE[set];
  const own =
    DESK_OVERRIDE[
      String(value ?? "")
        .trim()
        .toLowerCase()
    ];
  return own ?? DESK_TONE[toneOf(value, resource)];
}
