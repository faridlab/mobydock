import { useT } from "@/lib/i18n";
import { StatusPill } from "../primitives";
import type { Tone } from "../theme/tone";
import type { ScheduleState } from "./scheduleState";

/** The tone each state has unless a product says otherwise: running is green, waiting is blue, nothing runs is grey. */
export const SCHEDULE_TONES: Readonly<Record<ScheduleState, Tone>> = {
  live: "good",
  scheduled: "info",
  ended: "neutral",
  off: "neutral",
};

/**
 * One state of a window of dates as the status pill: `live`, `scheduled`, `ended` or `off`. The words come from the
 * skeleton's own language files; a product that names a state differently ("Aktif" for live, "Inactive" for off)
 * gives `words`, and one that colours a state differently gives `tones`. Either can name only the states it changes.
 *
 *   <ScheduleBadge state={scheduleState({ starts: row.starts_at, ends: row.ends_at, off: !row.visible })} />
 *   <ScheduleBadge state="scheduled" tones={{ scheduled: "warn" }} words={{ scheduled: "Coming up" }} />
 */
export function ScheduleBadge({
  state,
  words,
  tones,
  status,
}: {
  state: ScheduleState;
  /** The word shown for a state, over the language's own. */
  words?: Partial<Record<ScheduleState, string>>;
  /** The tone of a state, over {@link SCHEDULE_TONES}. */
  tones?: Partial<Record<ScheduleState, Tone>>;
  /** The value the pill carries as its state when it is not the state's own name (a product's stored word). */
  status?: string;
}) {
  const t = useT();
  return (
    <StatusPill
      status={status ?? state}
      tone={tones?.[state] ?? SCHEDULE_TONES[state]}
      label={words?.[state] ?? t(`shared.schedule.${state}`)}
    />
  );
}
