import type { ScheduleLabels } from "@mantine/schedule";
import { useMemo } from "react";
import { useLocale } from "@/lib/i18n";
import { t } from "@/lib/i18n/core";

/**
 * The words of Mantine Schedule's own controls (the month arrows, the view switch, the "+3 more" link, the empty
 * state) in the interface's language. The calendar and the timeline hand them to the Schedule as its `labels`;
 * the month and weekday names already follow the language through `AppDatesProvider`.
 */
export function scheduleLabels(): ScheduleLabels {
  return {
    today: t("views.schedule.today"),
    next: t("views.schedule.next"),
    previous: t("views.schedule.previous"),
    more: t("views.schedule.more"),
    day: t("views.schedule.day"),
    week: t("views.schedule.week"),
    month: t("views.schedule.month"),
    year: t("views.schedule.year"),
    allDay: t("views.schedule.allDay"),
    weekday: t("views.schedule.weekday"),
    timeSlot: t("views.schedule.timeSlot"),
    selectMonth: t("views.schedule.selectMonth"),
    selectYear: t("views.schedule.selectYear"),
    switchToDayView: t("views.schedule.switchToDayView"),
    switchToWeekView: t("views.schedule.switchToWeekView"),
    switchToMonthView: t("views.schedule.switchToMonthView"),
    switchToYearView: t("views.schedule.switchToYearView"),
    viewSelectLabel: t("views.schedule.viewSelectLabel"),
    noEvents: t("views.schedule.noEvents"),
    moreLabel: (hidden) => t("views.schedule.moreEvents", { n: hidden }),
    resource: t("views.schedule.resource"),
    resources: t("views.schedule.resources"),
    resourceSlot: t("views.schedule.resourceSlot"),
    agenda: t("views.schedule.agenda"),
  };
}

/** `scheduleLabels`, read again when the language changes. */
export function useScheduleLabels(): ScheduleLabels {
  const locale = useLocale();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words are read from the language in use
  return useMemo(() => scheduleLabels(), [locale]);
}
