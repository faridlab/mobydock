import { Text, type TextProps, UnstyledButton } from "@mantine/core";
import { useState } from "react";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useTouch } from "@/lib/touch";

/**
 * A moment said as "9 days ago", with the exact date one gesture away: held under the pointer as the tooltip,
 * and on a touch screen, which has no hover, a tap that swaps the words for the date and a second tap that
 * swaps them back. The touch face is a button that says which it is showing (`aria-pressed`) and carries the
 * other reading in its label, so a screen reader hears both without tapping.
 *
 * Nothing stands in for a moment that is missing: it draws a dash, as `formatRelative` does.
 */
export function RelativeTime({
  at,
  ...rest
}: { at: string | Date | null | undefined } & Omit<TextProps, "children">) {
  const touch = useTouch();
  const [exact, setExact] = useState(false);
  const relative = formatRelative(at);
  if (!at)
    return (
      <Text component="span" {...rest}>
        {relative}
      </Text>
    );
  const date = formatDateTime(at);
  const iso = at instanceof Date ? at.toISOString() : at;
  if (!touch) {
    return (
      <Text component="time" dateTime={iso} title={date} {...rest}>
        {relative}
      </Text>
    );
  }
  return (
    <UnstyledButton
      type="button"
      onClick={() => setExact((on) => !on)}
      aria-pressed={exact}
      aria-label={`${relative}, ${date}`}
      data-relative-time
      style={{ font: "inherit", textAlign: "inherit" }}
    >
      <Text component="time" dateTime={iso} {...rest}>
        {exact ? date : relative}
      </Text>
    </UnstyledButton>
  );
}
