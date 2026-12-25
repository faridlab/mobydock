import { useState } from "react";
import { t } from "@/lib/i18n/core";
import {
  currentPeriod,
  dayCount,
  type PeriodId,
  type PeriodSelection,
  previousSpan,
  resolveSelection,
  type Span,
  storeToday,
} from "@/lib/period";

/**
 * The days a report page reads: the ones the person picked and the ones they are compared with. Pure, so the
 * page only draws.
 */
export interface ReportSpans {
  period: PeriodId;
  /** The days the figures cover. */
  span: Span;
  /** The days they are compared with: the same period one earlier (see `previousSpan`). */
  previous: Span;
}

/** The spans of a selection, or null while a custom range misses an end. */
export function reportSpans(
  selection: PeriodSelection,
  today: string = storeToday(),
): ReportSpans | null {
  const span = resolveSelection(selection, today);
  if (!span) return null;
  return { period: selection.period, span, previous: previousSpan(span, selection.period) };
}

/** What the figures are compared with, in words: "the month before", or "the 7 days before" for a custom range. */
export function againstWords(period: PeriodId, previous: Span): string {
  return period === "custom"
    ? t("inputs.periodControl.against.custom", { count: dayCount(previous) })
    : t(`inputs.periodControl.against.${period}`);
}

/** The period a report page is on, opening on the one running now (`initial`, a month unless told otherwise). */
export function useReportPeriod(initial: PeriodId = "month") {
  const [selection, setSelection] = useState<PeriodSelection>(() => currentPeriod(initial));
  const today = storeToday();
  return { selection, setSelection, today, spans: reportSpans(selection, today) };
}
