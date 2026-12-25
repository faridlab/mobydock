import { Button, Menu, Stack } from "@mantine/core";
import { DatePicker, type DatePickerValue } from "@mantine/dates";
import { IconCalendarSearch, IconChevronDown } from "@tabler/icons-react";
import dayjs from "dayjs";
import { useState } from "react";
import { zonedDayEnd, zonedDayStart, zonedToday } from "@/lib/format";
import { type MessageKey, useT } from "@/lib/i18n";

/** Inclusive date window the list filters on, its days read on the store's clock. */
export interface DateRange {
  /** start of the first day */
  start: Date;
  /** end of the last day (23:59:59.999) */
  end: Date;
}

export type DatePreset =
  | "all"
  | "today"
  | "yesterday"
  | "last7"
  | "last30"
  | "last90"
  | "last6months"
  | "thisMonth"
  | "lastMonth"
  | "thisYear"
  | "custom";

/** Presets grouped the way they read: a rolling-window block and a calendar block. */
const ROLLING: DatePreset[] = ["today", "yesterday", "last7", "last30", "last90", "last6months"];

const CALENDAR: DatePreset[] = ["thisMonth", "lastMonth", "thisYear"];

/** The words each preset shows. */
const LABELS: Record<DatePreset, MessageKey> = {
  all: "table.dates.all",
  custom: "table.dates.custom",
  today: "table.dates.today",
  yesterday: "table.dates.yesterday",
  last7: "table.dates.last7",
  last30: "table.dates.last30",
  last90: "table.dates.last90",
  last6months: "table.dates.last6months",
  thisMonth: "table.dates.thisMonth",
  lastMonth: "table.dates.lastMonth",
  thisYear: "table.dates.thisYear",
};

/** Resolve a preset to a concrete inclusive [start, end] range (null = no filter). */
export function resolvePreset(preset: DatePreset): DateRange | null {
  // Calendar arithmetic on the store's date; only the two ends become instants, on the store's clock.
  const now = dayjs(zonedToday());
  const span = (from: dayjs.Dayjs, to: dayjs.Dayjs = now): DateRange => ({
    start: zonedDayStart(from.format("YYYY-MM-DD")),
    end: zonedDayEnd(to.format("YYYY-MM-DD")),
  });
  switch (preset) {
    case "all":
    case "custom":
      return null;
    case "today":
      return span(now);
    case "yesterday": {
      const y = now.subtract(1, "day");
      return span(y, y);
    }
    case "last7":
      return span(now.subtract(6, "day"));
    case "last30":
      return span(now.subtract(29, "day"));
    case "last90":
      return span(now.subtract(89, "day"));
    case "last6months":
      return span(now.subtract(6, "month"));
    case "thisMonth":
      return span(now.startOf("month"), now.endOf("month"));
    case "lastMonth": {
      const m = now.subtract(1, "month");
      return span(m.startOf("month"), m.endOf("month"));
    }
    case "thisYear":
      return span(now.startOf("year"), now.endOf("year"));
  }
}

function customToRange(r: DatePickerValue<"range">): DateRange | null {
  const [a, b] = r;
  if (!a || !b) return null;
  const day = (d: typeof a) => dayjs(d).format("YYYY-MM-DD");
  return { start: zonedDayStart(day(a)), end: zonedDayEnd(day(b)) };
}

/**
 * Date-range dropdown that sits next to the list search box. Presets resolve to a
 * concrete [start, end] window; "Custom range" reveals an inline range picker.
 * The parent owns how the range maps onto a wire filter (which date column).
 */
export function DateRangeFilter({
  value,
  onChange,
}: {
  value: DatePreset;
  onChange: (preset: DatePreset, range: DateRange | null) => void;
}) {
  const t = useT();
  const [opened, setOpened] = useState(false);
  const [custom, setCustom] = useState<DatePickerValue<"range">>([null, null]);
  const today = zonedToday();

  const buttonLabel =
    value === "custom" && custom[0] && custom[1]
      ? `${dayjs(custom[0]).format("DD MMM YYYY")} – ${dayjs(custom[1]).format("DD MMM YYYY")}`
      : t(LABELS[value]);

  function pick(preset: DatePreset) {
    onChange(preset, resolvePreset(preset));
    setOpened(false);
  }

  function onCustomChange(r: DatePickerValue<"range">) {
    setCustom(r);
    const range = customToRange(r);
    onChange("custom", range);
    if (range) setOpened(false); // both ends chosen → apply & close
  }

  const item = (p: DatePreset) => (
    <Menu.Item key={p} onClick={() => pick(p)} fw={value === p ? 600 : undefined}>
      {t(LABELS[p])}
    </Menu.Item>
  );

  return (
    <Menu
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      withinPortal
      closeOnItemClick={false}
      shadow="md"
      width={230}
    >
      <Menu.Target>
        <Button
          variant="default"
          leftSection={<IconCalendarSearch size={16} />}
          rightSection={<IconChevronDown size={14} />}
        >
          {buttonLabel}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item onClick={() => pick("all")} fw={value === "all" ? 600 : undefined}>
          {t("table.dates.all")}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Label>{t("table.dates.recent")}</Menu.Label>
        {ROLLING.map(item)}
        <Menu.Divider />
        <Menu.Label>{t("table.dates.calendar")}</Menu.Label>
        {CALENDAR.map(item)}
        <Menu.Divider />
        <Menu.Label>{t("table.dates.custom")}</Menu.Label>
        <Stack align="center" p="xs" pt={4}>
          <DatePicker
            type="range"
            value={custom}
            onChange={onCustomChange}
            maxDate={today}
            size="xs"
          />
        </Stack>
      </Menu.Dropdown>
    </Menu>
  );
}
