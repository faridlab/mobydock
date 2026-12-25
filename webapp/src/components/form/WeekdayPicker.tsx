import { Chip, Group, Input } from "@mantine/core";
import { useId } from "@mantine/hooks";
import { getLocale, useT } from "@/lib/i18n";

/** The ISO weekdays, Monday (1) to Sunday (7). */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/**
 * The name of an ISO weekday in the interface's language ("Mon", "Sen"). 2 Jan 2023 was a Monday, so the day of
 * the month is the weekday number plus one.
 */
export function weekdayName(
  day: number,
  style: "short" | "long" = "short",
  language: string = getLocale(),
): string {
  return new Intl.DateTimeFormat(language, { weekday: style, timeZone: "UTC" }).format(
    new Date(Date.UTC(2023, 0, 1 + day)),
  );
}

/** The days with `day` switched on or off, kept sorted and without repeats. */
export function toggleWeekday(value: readonly number[], day: number, on: boolean): number[] {
  const rest = value.filter((d) => d !== day);
  return (on ? [...rest, day] : rest).sort((a, b) => a - b);
}

/**
 * The days of the week as seven chips, Monday first, each a toggle a thumb can hit (the chips are 36px tall).
 * `value` holds the ISO weekday numbers chosen, 1 for Monday to 7 for Sunday; `onChange` gets them sorted. Plain
 * controlled component.
 */
export function WeekdayPicker({
  value,
  onChange,
  label,
  description,
  error,
  disabled = false,
}: {
  value: readonly number[];
  onChange: (value: number[]) => void;
  label?: string;
  description?: string;
  error?: string;
  disabled?: boolean;
}) {
  const t = useT();
  const id = useId();
  return (
    <Input.Wrapper
      id={id}
      label={label}
      description={description}
      error={error}
      role="group"
      aria-label={label ?? t("shared.weekdays.label")}
    >
      <Group gap={6} mt={6} wrap="wrap">
        {WEEKDAYS.map((day) => (
          <Chip
            key={day}
            size="sm"
            variant="outline"
            checked={value.includes(day)}
            disabled={disabled}
            onChange={(on) => onChange(toggleWeekday(value, day, on))}
            data-weekday={day}
            title={weekdayName(day, "long")}
          >
            {weekdayName(day)}
          </Chip>
        ))}
      </Group>
    </Input.Wrapper>
  );
}
