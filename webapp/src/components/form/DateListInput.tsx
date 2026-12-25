import { Button, Group, Input, Text, TextInput } from "@mantine/core";
import { useId } from "@mantine/hooks";
import { IconX } from "@tabler/icons-react";
import { useState } from "react";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The dates after adding `incoming` (`YYYY-MM-DD`) to `value`: anything that is not a date written that way,
 * repeats and, past `max`, the extra ones are dropped, and the result is sorted.
 */
export function addDates(value: readonly string[], incoming: string, max?: number): string[] {
  const day = incoming.trim();
  if (!ISO_DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return [...value];
  if (value.includes(day)) return [...value];
  if (max !== undefined && value.length >= max) return [...value];
  return [...value, day].sort();
}

/**
 * A list of calendar dates, kept sorted: closed days, holidays. A date is picked in the browser's own date
 * control (the phone's wheel on a phone) and added with the button; each date in the list is a pill that takes
 * itself out when pressed. `value` holds `YYYY-MM-DD` strings, with no time zone attached, so a day stays the day it was
 * picked. Plain controlled component.
 */
export function DateListInput({
  value,
  onChange,
  label,
  description,
  error,
  disabled = false,
  maxItems,
  min,
}: {
  value: readonly string[];
  onChange: (value: string[]) => void;
  label?: string;
  description?: string;
  error?: string;
  disabled?: boolean;
  maxItems?: number;
  /** The earliest date that may be picked (`YYYY-MM-DD`). */
  min?: string;
}) {
  const t = useT();
  const id = useId();
  const [draft, setDraft] = useState("");
  const full = maxItems !== undefined && value.length >= maxItems;

  const add = () => {
    onChange(addDates(value, draft, maxItems));
    setDraft("");
  };

  return (
    <Input.Wrapper id={id} label={label} description={description} error={error}>
      <Group gap="xs" mt={6} align="flex-end" wrap="nowrap">
        <TextInput
          type="date"
          aria-label={t("shared.dates.pick")}
          value={draft}
          min={min}
          disabled={disabled || full}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          style={{ flex: 1, minWidth: 0 }}
        />
        <Button
          variant="default"
          disabled={disabled || full || !ISO_DAY.test(draft)}
          onClick={add}
          style={{ flex: "none" }}
        >
          {t("shared.dates.add")}
        </Button>
      </Group>
      {value.length === 0 ? (
        <Text size="sm" c="dimmed" mt={8}>
          {t("shared.dates.none")}
        </Text>
      ) : (
        <Group gap={6} mt={8} data-date-list>
          {value.map((day) => (
            <Button
              key={day}
              variant="default"
              size="sm"
              radius="xl"
              rightSection={<IconX size={14} stroke={1.8} aria-hidden />}
              aria-label={t("shared.dates.remove", { date: formatDate(day) })}
              disabled={disabled}
              onClick={() => onChange(value.filter((d) => d !== day))}
            >
              {formatDate(day)}
            </Button>
          ))}
        </Group>
      )}
    </Input.Wrapper>
  );
}
