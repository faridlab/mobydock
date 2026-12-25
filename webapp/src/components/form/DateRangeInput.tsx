import { Button, Group, Stack } from "@mantine/core";
import { DatePickerInput, type DatePickerInputProps } from "@mantine/dates";
import dayjs from "dayjs";
import { type FieldValues, useController } from "react-hook-form";
import { inStoreZone, zonedToday } from "@/lib/format";
import { type MessageKey, useT } from "@/lib/i18n";
import type { RHFBaseProps } from "./rhfBase";

/** A `[start, end]` pair of 'YYYY-MM-DD' strings (Mantine v9 date strings). */
export type DateRange = [string | null, string | null];

export interface DateRangeInputProps
  extends Omit<DatePickerInputProps<"range">, "type" | "value" | "onChange"> {
  value?: DateRange;
  onChange?: (value: DateRange) => void;
  /** Show Today / This week / This month quick-select chips. */
  showPresets?: boolean;
}

const day = (d: dayjs.Dayjs) => d.format("YYYY-MM-DD");

/**
 * Ranges a report usually offers, read on the store's clock: this month so far, the whole of last month, and the last
 * `n` days ending today. They fit Mantine's own `presets` list beside the calendar:
 * `presets={[{ value: dateRanges.lastMonth() as [string, string], label: "Last month" }]}`.
 */
export const dateRanges = {
  today: (now: Date = new Date()): [string, string] => [zonedToday(now), zonedToday(now)],
  /** The whole week, and below the whole month, that hold today. */
  thisWeek: (now: Date = new Date()): [string, string] => {
    const today = dayjs(zonedToday(now));
    return [day(today.startOf("week")), day(today.endOf("week"))];
  },
  thisMonth: (now: Date = new Date()): [string, string] => {
    const today = dayjs(zonedToday(now));
    return [day(today.startOf("month")), day(today.endOf("month"))];
  },
  monthToDate: (now: Date = new Date()): [string, string] => {
    const today = inStoreZone(now);
    return [day(today.startOf("month")), day(today)];
  },
  lastMonth: (now: Date = new Date()): [string, string] => {
    // The month's last day is the day before this month starts: `endOf("month")` on a zoned date is read in the
    // browser's zone and lands a day late when the browser is behind the store.
    const thisMonth = inStoreZone(now).startOf("month");
    return [day(thisMonth.subtract(1, "month")), day(thisMonth.subtract(1, "day"))];
  },
  lastDays: (n: number, now: Date = new Date()): [string, string] => {
    const today = inStoreZone(now);
    return [day(today.subtract(n - 1, "day")), day(today)];
  },
};

const PRESETS: { label: MessageKey; range: () => DateRange }[] = [
  { label: "inputs.dates.today", range: () => dateRanges.today() },
  { label: "inputs.dates.thisWeek", range: () => dateRanges.thisWeek() },
  { label: "inputs.dates.thisMonth", range: () => dateRanges.thisMonth() },
];

/** Date-range picker on Mantine `DatePickerInput type="range"` with optional
 *  preset chips (covers mobile DateRangeTextField). */
export function DateRangeInput({ value, onChange, showPresets, ...props }: DateRangeInputProps) {
  const t = useT();
  return (
    <Stack gap={6}>
      <DatePickerInput
        type="range"
        clearable
        value={value ?? [null, null]}
        onChange={(v) => onChange?.(v as DateRange)}
        {...props}
      />
      {showPresets && (
        <Group gap="xs">
          {PRESETS.map((p) => (
            <Button
              key={p.label}
              variant="light"
              size="compact-xs"
              onClick={() => onChange?.(p.range())}
            >
              {t(p.label)}
            </Button>
          ))}
        </Group>
      )}
    </Stack>
  );
}

export function RHFDateRangeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<DateRangeInputProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <DateRangeInput
      {...props}
      value={field.value ?? [null, null]}
      onChange={field.onChange}
      error={fieldState.error?.message}
    />
  );
}
