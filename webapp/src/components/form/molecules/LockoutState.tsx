import { Badge, Group, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";

/**
 * Whether a subject is currently locked, and when it clears.
 *
 * Five entities: `User` and `MFADevice` (failed sign-ins), `KioskPin` (failed PINs),
 * `FileLock` (an editing lock), and `FiscalPeriod` — the last is a period close rather
 * than a failed-attempt lockout, so it binds `locked_until` and `reason` only and the
 * attempt counter simply does not render.
 *
 * Read-only. Slots: `locked_until`, `attempts`, `max_attempts`, `last_attempt_at`,
 * `reason`.
 */

/** Locked only while the timestamp is in the future — a past `locked_until` has
 *  expired and the subject is usable again, which is the whole point of the field. */
export function isLocked(lockedUntil: unknown, now = Date.now()): boolean {
  if (typeof lockedUntil !== "string" || !lockedUntil) return false;
  const t = Date.parse(lockedUntil);
  return !Number.isNaN(t) && t > now;
}

export function LockoutState({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [until, attempts, max, lastAt, reason] = useWatch({
    control,
    name: [
      bind.locked_until ?? "",
      bind.attempts ?? "",
      bind.max_attempts ?? "",
      bind.last_attempt_at ?? "",
      bind.reason ?? "",
    ],
  }) as unknown[];

  const locked = isLocked(until);
  const n = typeof attempts === "number" ? attempts : undefined;
  const m = typeof max === "number" ? max : undefined;
  if (!locked && n === undefined) return null;

  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <Badge color={locked ? "red" : "green"} variant="light">
          {locked ? t("inputs.lockout.locked") : t("inputs.lockout.notLocked")}
        </Badge>
        {locked && typeof until === "string" && (
          <Text size="xs" c="dimmed" title={formatDateTime(until)}>
            {t("inputs.lockout.clears", { when: formatRelative(until) })}
          </Text>
        )}
      </Group>
      {n !== undefined && (
        <Text size="xs" c={m !== undefined && n >= m ? "red" : "dimmed"}>
          {m !== undefined
            ? t("inputs.lockout.failedOf", { n, max: m })
            : t("inputs.lockout.failed", { count: n })}
          {typeof lastAt === "string" && lastAt
            ? t("inputs.lockout.last", { when: formatRelative(lastAt) })
            : ""}
        </Text>
      )}
      {typeof reason === "string" && reason && (
        <Text size="xs" c="dimmed">
          {reason}
        </Text>
      )}
    </Stack>
  );
}
