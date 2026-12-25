import { Group, Paper, Stack, Switch, Text } from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import { type FieldValues, useController } from "react-hook-form";
import { type MessageKey, useT } from "@/lib/i18n";
import type { RHFBaseProps } from "./rhfBase";

/** One day's open/closed/24h schedule. Matches the onboarding `DaySchedule`. */
export interface DayHours {
  isOpen: boolean;
  is24Hours: boolean;
  openTime: string;
  closeTime: string;
}

interface OperatingHoursInputProps {
  /** Days to render, in display order (e.g. Mon→Sun). */
  days: ReadonlyArray<{ key: string; label: string }>;
  /** Per-day schedule keyed by `day.key`. */
  value: Record<string, DayHours>;
  /** Patch one day's schedule (merged by the parent). */
  onChange: (key: string, patch: Partial<DayHours>) => void;
  error?: React.ReactNode;
  /** Open/close shown when a day is marked 24h. Default 00:00–23:59. */
  fullDay?: { open: string; close: string };
}

const DEFAULT_FULL_DAY = { open: "00:00", close: "23:59" } as const;

/**
 * Reusable per-day operating-hours editor: an open/closed switch, a 24h toggle,
 * and an open–close time range per day. Controlled and form-library-agnostic —
 * the parent owns the `value` map and merges each `onChange` patch. Extracted
 * from the onboarding HoursStep so any screen (outlet edit, service hours, …)
 * reuses the same control.
 */
export function OperatingHoursInput({
  days,
  value,
  onChange,
  error,
  fullDay = DEFAULT_FULL_DAY,
}: OperatingHoursInputProps) {
  const t = useT();
  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="xs">
        {error && (
          <Text c="red" size="sm">
            {error}
          </Text>
        )}
        {days.map((d) => {
          const s = value[d.key];
          if (!s) return null;
          return (
            <Group key={d.key} justify="space-between" wrap="nowrap">
              <Switch
                label={d.label}
                checked={s.isOpen}
                onChange={(e) => onChange(d.key, { isOpen: e.currentTarget.checked })}
                w={130}
              />
              <Group gap="xs" wrap="nowrap">
                <Switch
                  label={t("inputs.hours.fullDay")}
                  disabled={!s.isOpen}
                  checked={s.is24Hours}
                  onChange={(e) => onChange(d.key, { is24Hours: e.currentTarget.checked })}
                />
                <TimeInput
                  aria-label={t("inputs.hours.open", { day: d.label })}
                  disabled={!s.isOpen || s.is24Hours}
                  value={s.is24Hours ? fullDay.open : s.openTime}
                  onChange={(e) => onChange(d.key, { openTime: e.currentTarget.value })}
                  w={120}
                />
                <Text c="dimmed">–</Text>
                <TimeInput
                  aria-label={t("inputs.hours.close", { day: d.label })}
                  disabled={!s.isOpen || s.is24Hours}
                  value={s.is24Hours ? fullDay.close : s.closeTime}
                  onChange={(e) => onChange(d.key, { closeTime: e.currentTarget.value })}
                  w={120}
                />
              </Group>
            </Group>
          );
        })}
      </Stack>
    </Paper>
  );
}

/** Default Monday→Sunday rows when an RHF consumer doesn't pass its own `days`. */
/** The week, Monday first; each day's name is read in the current language. */
const DEFAULT_DAYS: ReadonlyArray<{ key: string; label: MessageKey }> = [
  { key: "monday", label: "inputs.day.monday" },
  { key: "tuesday", label: "inputs.day.tuesday" },
  { key: "wednesday", label: "inputs.day.wednesday" },
  { key: "thursday", label: "inputs.day.thursday" },
  { key: "friday", label: "inputs.day.friday" },
  { key: "saturday", label: "inputs.day.saturday" },
  { key: "sunday", label: "inputs.day.sunday" },
];

const EMPTY_DAY: DayHours = {
  isOpen: false,
  is24Hours: false,
  openTime: "09:00",
  closeTime: "17:00",
};

/**
 * RHF bridge for `OperatingHoursInput`. The form value is the whole per-day
 * schedule object (`Record<string, DayHours>`); each per-day patch is merged back
 * into it. Missing days seed from `EMPTY_DAY` so the control always has a row to render.
 */
export function RHFOperatingHoursInput<T extends FieldValues>({
  control,
  name,
  days,
  disabled,
}: RHFBaseProps<T> & {
  days?: ReadonlyArray<{ key: string; label: string }>;
  disabled?: boolean;
}) {
  const t = useT();
  const { field, fieldState } = useController({ control, name });
  const shown = days ?? DEFAULT_DAYS.map((d) => ({ key: d.key, label: t(d.label) }));
  const value: Record<string, DayHours> = field.value ?? {};
  // `filled` is for DISPLAY only — it seeds EMPTY_DAY for unrendered days so every row
  // shows. Writes merge onto the ORIGINAL `value`, so we never persist synthetic rows the
  // user didn't touch, nor drop stored day-keys outside the rendered `days` set.
  const filled = Object.fromEntries(shown.map((d) => [d.key, value[d.key] ?? EMPTY_DAY]));
  return (
    <OperatingHoursInput
      days={shown}
      value={filled}
      error={fieldState.error?.message}
      onChange={
        disabled
          ? () => {}
          : (key, patch) =>
              field.onChange({ ...value, [key]: { ...(value[key] ?? EMPTY_DAY), ...patch } })
      }
    />
  );
}
