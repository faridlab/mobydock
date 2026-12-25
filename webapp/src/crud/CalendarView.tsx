import { Text } from "@mantine/core";
import {
  ResourcesMonthView,
  Schedule,
  type ScheduleEventData,
  type ScheduleResourceData,
  type ScheduleViewLevel,
} from "@mantine/schedule";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import { useT } from "@/lib/i18n";
import type { CalendarFields } from "./calendarFields";
import { useResourceList } from "./hooks";
import { useScheduleLabels } from "./scheduleLabels";
import type { AnyResourceDescriptor, FilterSpec } from "./types";

type Row = Record<string, unknown>;

/** The most rows a calendar reads for the range on screen. */
export const CALENDAR_LIMIT = 500;

const day = (d: dayjs.Dayjs) => d.format("YYYY-MM-DD");

/** The days a view covers around a date: the month's weeks, or the week. */
function rangeOf(date: string, view: ScheduleViewLevel) {
  const d = dayjs(date);
  if (view === "week") return { from: d.startOf("week"), to: d.endOf("week") };
  if (view === "day") return { from: d.startOf("day"), to: d.endOf("day") };
  return { from: d.startOf("month").subtract(7, "day"), to: d.endOf("month").add(7, "day") };
}

/**
 * The rows that fall in the range on screen: a span that overlaps it, or a day
 * inside it. Read on the server with the list's own filters, at most
 * `CALENDAR_LIMIT` of them; the caller says so when there are more.
 */
export function useCalendarRows({
  d,
  fields,
  filters,
  search,
  reads,
  date,
  view,
  enabled,
}: {
  d: AnyResourceDescriptor;
  fields: CalendarFields | undefined;
  filters: readonly FilterSpec[];
  search?: string;
  reads?: string[];
  date: string;
  view: ScheduleViewLevel;
  enabled: boolean;
}) {
  const { from, to } = rangeOf(date, view);
  const where: FilterSpec[] = fields
    ? fields.end
      ? [
          ...filters,
          { field: fields.start, op: "lte", value: day(to) },
          { field: fields.end, op: "gte", value: day(from) },
        ]
      : [
          ...filters,
          { field: fields.start, op: "gte", value: day(from) },
          { field: fields.start, op: "lte", value: day(to) },
        ]
    : [...filters];
  const q = useResourceList(enabled && fields ? d : undefined, {
    page: 1,
    pageSize: CALENDAR_LIMIT,
    filters: where,
    search,
    fields: reads,
    sort: [{ field: fields?.start ?? "id", dir: "asc" }],
  });
  return {
    rows: (q.data?.data ?? []) as Row[],
    total: q.data?.total,
    isPending: q.isPending,
    error: q.error,
  };
}

/** A tone as the Mantine colour the schedule paints an event with. */
const TONE_COLOR: Record<string, string> = {
  good: "green",
  accent: "indigo",
  warn: "yellow",
  crit: "red",
  neutral: "gray",
};

/**
 * Records on a calendar, read-only: a month (or a week, or a day) with each
 * record as an event titled by whose and what it is, coloured by its state. A
 * click opens the record; nothing drags, since a date moves through the record
 * and its verbs, not by being dropped on another day.
 */
export function CalendarView({
  fields,
  rows,
  total,
  date,
  onDate,
  view,
  onView,
  titleOf,
  toneOf,
  onOpen,
  noun,
}: {
  fields: CalendarFields;
  rows: Row[];
  total?: number;
  date: string;
  onDate: (date: string) => void;
  view: ScheduleViewLevel;
  onView: (view: ScheduleViewLevel) => void;
  titleOf: (row: Row) => string;
  toneOf: (row: Row) => string;
  onOpen?: (row: Row) => void;
  noun: string;
}) {
  const t = useT();
  const labels = useScheduleLabels();
  const events = useMemo<ScheduleEventData[]>(
    () =>
      rows
        .filter((r) => r[fields.start])
        .map((r) => {
          const startRaw = String(r[fields.start]);
          const endRaw = String((fields.end && r[fields.end]) || startRaw);
          const start = fields.withTime
            ? dayjs(startRaw).format("YYYY-MM-DD HH:mm:ss")
            : `${startRaw.slice(0, 10)} 00:00:00`;
          const end = fields.withTime
            ? dayjs(endRaw).format("YYYY-MM-DD HH:mm:ss")
            : `${day(dayjs(endRaw.slice(0, 10)).add(1, "day"))} 00:00:00`;
          return {
            id: String(r.id),
            title: titleOf(r),
            start,
            end,
            color: TONE_COLOR[toneOf(r)] ?? "gray",
            payload: r,
          };
        }),
    [rows, fields, titleOf, toneOf],
  );
  const shown = rows.length;
  return (
    <div style={{ padding: 16 }}>
      {total != null && total > shown ? (
        <Text fz={12.5} c="var(--bb-muted)" mb={10}>
          {t("views.calendar.capped", { shown, total, noun })}
        </Text>
      ) : null}
      <Schedule
        date={date}
        onDateChange={onDate}
        view={view}
        onViewChange={onView}
        events={events}
        mode="static"
        labels={labels}
        onEventClick={onOpen ? (e) => onOpen(e.payload as Row) : undefined}
        radius="md"
      />
    </div>
  );
}

/**
 * Records on a timeline, read-only: one row per person (or per record when the
 * records are about no one), each span a bar across the days it covers — who is
 * away when, and where the spans overlap, at a glance. Week or month; a click
 * opens the record; nothing drags or stretches, for the reason the calendar
 * gives.
 */
export function TimelineView({
  fields,
  rows,
  total,
  date,
  onDate,
  laneNoun,
  rowOf,
  titleOf,
  toneOf,
  onOpen,
  noun,
}: {
  fields: CalendarFields;
  rows: Row[];
  total?: number;
  date: string;
  onDate: (date: string) => void;
  /** What a lane is, for the corner above them: "Employee", "Request". */
  laneNoun: string;
  /** The timeline row a record sits on: a person, or the record itself. */
  rowOf: (row: Row) => { id: string; label: string };
  titleOf: (row: Row) => string;
  toneOf: (row: Row) => string;
  onOpen?: (row: Row) => void;
  noun: string;
}) {
  const t = useT();
  const labels = useScheduleLabels();
  const { resources, events } = useMemo(() => {
    const byId = new Map<string, ScheduleResourceData>();
    const evs: ScheduleEventData[] = [];
    // The read reaches a week either side of the month; a lane is drawn only
    // for a span that touches the month itself, or it would show no bar.
    const first = day(dayjs(date).startOf("month"));
    const last = day(dayjs(date).endOf("month"));
    for (const r of rows) {
      if (!r[fields.start]) continue;
      const s = String(r[fields.start]).slice(0, 10);
      const e = String((fields.end && r[fields.end]) || r[fields.start]).slice(0, 10);
      if (s > last || e < first) continue;
      const lane = rowOf(r);
      if (!byId.has(lane.id)) byId.set(lane.id, { id: lane.id, label: lane.label });
      const startRaw = String(r[fields.start]);
      const endRaw = String((fields.end && r[fields.end]) || startRaw);
      evs.push({
        id: String(r.id),
        title: titleOf(r),
        start: fields.withTime
          ? dayjs(startRaw).format("YYYY-MM-DD HH:mm:ss")
          : `${startRaw.slice(0, 10)} 00:00:00`,
        end: fields.withTime
          ? dayjs(endRaw).format("YYYY-MM-DD HH:mm:ss")
          : `${day(dayjs(endRaw.slice(0, 10)).add(1, "day"))} 00:00:00`,
        color: TONE_COLOR[toneOf(r)] ?? "gray",
        resourceId: lane.id,
        payload: r,
      });
    }
    const lanes = [...byId.values()].sort((a, b) => String(a.label).localeCompare(String(b.label)));
    return { resources: lanes, events: evs };
  }, [rows, fields, rowOf, titleOf, toneOf, date]);
  return (
    <div style={{ padding: 16 }}>
      {total != null && total > rows.length ? (
        <Text fz={12.5} c="var(--bb-muted)" mb={10}>
          {t("views.calendar.capped", { shown: rows.length, total, noun })}
        </Text>
      ) : null}
      <ResourcesMonthView
        date={date}
        onDateChange={onDate}
        resources={resources}
        events={events}
        mode="static"
        rowHeight={40}
        dayWidth={44}
        labels={{ ...labels, resources: laneNoun }}
        // A timeline of date spans reads by the month; the day and week views are by the hour.
        viewSelectProps={{ views: [] }}
        onEventClick={onOpen ? (e) => onOpen(e.payload as Row) : undefined}
        radius="md"
      />
      {resources.length === 0 ? (
        <Text fz={13} c="var(--bb-muted)" py="xl" ta="center">
          {t("views.timeline.empty")}
        </Text>
      ) : null}
    </div>
  );
}

/** Today, as the calendar's first date. */
export const todayKey = () => day(dayjs());

/** A starting view for the calendar. */
export const useCalendarState = () => {
  const [date, setDate] = useState(todayKey);
  const [view, setView] = useState<ScheduleViewLevel>("month");
  return { date, setDate, view, setView };
};
