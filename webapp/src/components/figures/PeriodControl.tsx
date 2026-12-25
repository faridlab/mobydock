import { ActionIcon, Button, Group, Popover, UnstyledButton } from "@mantine/core";
import { DatePicker, MonthPicker, WeekPicker, YearPicker } from "@mantine/dates";
import { IconCalendar, IconChevronDown } from "@tabler/icons-react";
import { useState } from "react";
import { type MessageKey, useT } from "@/lib/i18n";
import {
  type CalendarPeriod,
  isCurrentPeriod,
  type PeriodId,
  type PeriodSelection,
  periodRange,
  resolveSelection,
  type Span,
  spanWords,
  stepAnchor,
  storeToday,
} from "@/lib/period";
import { Segmented } from "../controls";
import { DateRangeInput } from "../form/DateRangeInput";
import s from "./periodControl.module.css";

const ALL: readonly PeriodId[] = ["day", "week", "month", "year", "custom"];

/** The words of a period in the dictionary, so a typed key stays checked. */
const WORD = {
  day: "inputs.periodControl.day",
  week: "inputs.periodControl.week",
  month: "inputs.periodControl.month",
  year: "inputs.periodControl.year",
  custom: "inputs.periodControl.custom",
} as const satisfies Record<PeriodId, MessageKey>;

const UNIT = {
  day: "inputs.periodControl.unit.day",
  week: "inputs.periodControl.unit.week",
  month: "inputs.periodControl.unit.month",
  year: "inputs.periodControl.unit.year",
} as const satisfies Record<CalendarPeriod, MessageKey>;

const CURRENT = {
  day: "inputs.periodControl.current.day",
  week: "inputs.periodControl.current.week",
  month: "inputs.periodControl.current.month",
  year: "inputs.periodControl.current.year",
} as const satisfies Record<CalendarPeriod, MessageKey>;

const BEFORE = {
  day: "inputs.periodControl.before.day",
  week: "inputs.periodControl.before.week",
  month: "inputs.periodControl.before.month",
  year: "inputs.periodControl.before.year",
} as const satisfies Record<CalendarPeriod, MessageKey>;

/**
 * Chooses the days a home or a report page looks at. A switch names the period (day, week, month, year, or a
 * custom range); for the four calendar periods, arrows step to the one before and back toward the current one, and
 * the button between them names the span on screen and opens a calendar at the period's own level, with a shortcut
 * to the period just before ("Last month") and one back to the current ("This month"). Nothing after today can be
 * chosen. A custom range is picked in a date-range field instead.
 *
 * Controlled by a `PeriodSelection`; `resolveSelection` turns it into the days it covers. Days are the store's
 * (`setTimezone`), written "YYYY-MM-DD".
 */
export function PeriodControl({
  value,
  onChange,
  periods = ALL,
  today = storeToday(),
}: {
  value: PeriodSelection;
  onChange: (next: PeriodSelection) => void;
  /** Which periods the switch offers, in order. */
  periods?: readonly PeriodId[];
  /** The store's today, "YYYY-MM-DD"; leave out to read the clock. */
  today?: string;
}) {
  const t = useT();
  const span = resolveSelection(value, today);

  const choose = (period: PeriodId) => {
    if (period === value.period) return;
    // A custom range starts on the days that were on screen, so the field is never empty to begin with.
    onChange({
      period,
      anchor: null,
      range: period === "custom" && span ? span : value.range,
    });
  };

  return (
    <div className={s.root}>
      <Segmented
        size="sm"
        options={periods}
        value={value.period}
        onChange={choose}
        labelOf={(p) => t(WORD[p])}
      />
      {value.period === "custom" ? (
        <DateRangeInput
          aria-label={t("inputs.periodControl.range")}
          placeholder={t("inputs.periodControl.pickRange")}
          value={value.range}
          onChange={(range) => onChange({ ...value, range })}
          maxDate={today}
          valueFormat="D MMM YYYY"
          miw={240}
        />
      ) : (
        <Stepper
          period={value.period}
          anchor={value.anchor}
          span={span as Span}
          today={today}
          onAnchor={(anchor) => onChange({ ...value, anchor })}
        />
      )}
    </div>
  );
}

function Stepper({
  period,
  anchor,
  span,
  today,
  onAnchor,
}: {
  period: CalendarPeriod;
  anchor: string | null;
  span: Span;
  today: string;
  onAnchor: (anchor: string | null) => void;
}) {
  const t = useT();
  const [opened, setOpened] = useState(false);
  const label = spanWords(span, period);
  const unit = t(UNIT[period]);
  const current = anchor === null;
  const pick = (value: string | null) => {
    if (!value) return;
    const picked = value.slice(0, 10);
    onAnchor(isCurrentPeriod(period, picked, today) ? null : picked);
    setOpened(false);
  };
  const before = stepAnchor(period, null, -1, today);
  const onBefore = before !== null && anchor !== null && isCurrentPeriod(period, anchor, before);
  const shared = { maxDate: today, size: "sm" as const };
  const at = anchor ?? today;
  const [start] = periodRange(period, at, today);

  return (
    <Group gap={6} wrap="nowrap" className={s.stepper}>
      <ActionIcon
        variant="default"
        size={36}
        aria-label={t("inputs.period.previous", { unit })}
        onClick={() => onAnchor(stepAnchor(period, anchor, -1, today))}
      >
        ‹
      </ActionIcon>
      <Popover opened={opened} onChange={setOpened} position="bottom" shadow="md" withinPortal>
        <Popover.Target>
          <UnstyledButton
            className={s.span}
            aria-haspopup="dialog"
            aria-expanded={opened}
            aria-label={t("inputs.periodControl.choose", { span: label })}
            onClick={() => setOpened((o) => !o)}
          >
            <IconCalendar size={16} stroke={1.6} aria-hidden />
            <span className={s.spanText}>{label}</span>
            <IconChevronDown size={14} stroke={1.6} aria-hidden />
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown p="sm">
          {period === "day" ? (
            <DatePicker {...shared} value={at} defaultDate={at} onChange={pick} />
          ) : period === "week" ? (
            <WeekPicker
              {...shared}
              firstDayOfWeek={1}
              value={start}
              defaultDate={start}
              onChange={pick}
            />
          ) : period === "month" ? (
            <MonthPicker {...shared} value={start} defaultDate={start} onChange={pick} />
          ) : (
            <YearPicker {...shared} value={start} defaultDate={start} onChange={pick} />
          )}
          <Group gap="xs" mt="xs" justify="flex-end">
            {before ? (
              <Button
                size="xs"
                variant={onBefore ? "filled" : "light"}
                onClick={() => onAnchor(before)}
              >
                {t(BEFORE[period])}
              </Button>
            ) : null}
            {current ? null : (
              <Button size="xs" variant="default" onClick={() => onAnchor(null)}>
                {t(CURRENT[period])}
              </Button>
            )}
          </Group>
        </Popover.Dropdown>
      </Popover>
      <ActionIcon
        variant="default"
        size={36}
        disabled={current}
        aria-label={t("inputs.period.next", { unit })}
        onClick={() => onAnchor(stepAnchor(period, anchor, 1, today))}
      >
        ›
      </ActionIcon>
    </Group>
  );
}
