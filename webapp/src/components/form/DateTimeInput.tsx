import { Text } from "@mantine/core";
import { DateTimePicker, type DateTimePickerProps } from "@mantine/dates";
import type { Ref } from "react";
import { fromZonedInput, getTimezone, inStoreZone, zoneLabel } from "@/lib/format";
import { useT } from "@/lib/i18n";

export interface DateTimeInputProps
  extends Omit<DateTimePickerProps, "value" | "defaultValue" | "onChange" | "type"> {
  /** The moment as a UTC instant ("2026-11-19T03:00:00.000Z"), or null for none. */
  value: string | null | undefined;
  /** The new moment as a UTC ISO string with a `Z`, or null when the field is cleared. */
  onChange: (value: string | null) => void;
  /** The field itself, a button that opens the calendar. */
  ref?: Ref<HTMLButtonElement>;
}

/** The wall-clock form the picker speaks. */
const PICKER_FORMAT = "YYYY-MM-DD HH:mm:ss";

/**
 * A UTC instant as the picker's wall-clock value in the store's zone: "2026-11-19T03:00:00Z" in Asia/Jakarta
 * is "2026-11-19 10:00:00". Null for none or for a value that is not a date.
 */
export function toZonedPicker(iso: string | Date | null | undefined): string | null {
  if (!iso) return null;
  const at = inStoreZone(iso);
  return at.isValid() ? at.format(PICKER_FORMAT) : null;
}

/**
 * The picker's wall-clock value, read as the store's time, as a UTC instant with a `Z`: "2026-11-19 10:00:00"
 * in Asia/Jakarta is "2026-11-19T03:00:00.000Z". Null for none.
 */
export function fromZonedPicker(local: string | null | undefined): string | null {
  return fromZonedInput(local);
}

/**
 * A date and time in the store's own zone, for forms. It is Mantine's date-time picker (a calendar and a time
 * field in one dropdown), styled like every other field, with the zone's short label ("WIB") inside the field
 * on the right so nobody has to guess. It shows and accepts the store's wall-clock time (Asia/Jakarta for a
 * store in Jakarta, whatever zone the browser is in) and gives out a UTC instant with a `Z`, as the services
 * expect, or null when cleared.
 *
 * The zone is the one given to `setTimezone` (`@/lib/format`), set once at startup. A time the zone skips (a
 * spring-forward hour) is moved forward by the zone's rules, and one it repeats (an autumn hour) reads as the
 * first. Forms, screens of their own and list cells (`DateTimeCell`) all use it, so a time reads and is typed
 * the same wherever it is changed.
 */
export function DateTimeInput({
  value,
  onChange,
  clearable = true,
  valueFormat = "DD MMM YYYY, HH:mm",
  placeholder,
  ...rest
}: DateTimeInputProps) {
  const t = useT();
  const zone = getTimezone();
  const label = zoneLabel(zone);
  const shown = toZonedPicker(value);
  // The clear button and the zone label share the right of the field.
  const withClear = clearable && !!shown && !rest.disabled && !rest.readOnly;
  return (
    <DateTimePicker
      {...rest}
      clearable={clearable}
      valueFormat={valueFormat}
      placeholder={placeholder ?? t("shared.datetime.placeholder")}
      value={shown}
      onChange={(next) => onChange(fromZonedPicker(next))}
      clearButtonProps={{ "aria-label": t("common.clear") }}
      rightSection={
        <Text
          component="span"
          fz={12.5}
          fw={500}
          c="var(--bb-dim)"
          title={t("shared.datetime.zone", { zone })}
          data-zone
          style={{ whiteSpace: "nowrap", pointerEvents: "none" }}
        >
          {label}
        </Text>
      }
      rightSectionWidth={withClear ? 72 : 48}
      rightSectionPointerEvents={withClear ? "all" : "none"}
    />
  );
}
