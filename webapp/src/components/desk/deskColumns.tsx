import { Box, Group, Text } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { RowTone } from "@/components/DataTable";
import { Avatar } from "@/components/primitives";
import { formatDate, formatRelative } from "@/lib/format";
import { t as tNow } from "@/lib/i18n/core";
import { initialsOf } from "@/lib/initials";
import { type DeskTone, ToneChip } from "./ToneChip";

/**
 * Column shapes for desk tables: the same things a queue row said — who, what,
 * how late — laid out as columns a person can sort, search, hide and export.
 *
 * A long queue drawn row by row reads well for ten lines and not for two
 * hundred; a table keeps the reading and adds the handling. These cells are
 * why the move costs nothing in what a row tells you.
 */

const initials = (name: string) => initialsOf(name, "?");

/** The same wash the queue stripe used, for the table's row edge. */
export const rowToneOf = (tone: DeskTone | undefined): RowTone | undefined =>
  tone && tone !== "neutral" ? tone : undefined;

/** The lead column: a person's avatar, their name, and a quiet line under it. */
export function personColumn<T>({
  id = "person",
  header = tNow("inputs.desk.person"),
  name,
  sub,
  tag,
}: {
  id?: string;
  header?: string;
  name: (row: T) => string;
  /** The line under the name: an employee number, a department. */
  sub?: (row: T) => ReactNode;
  /** A small grey tag after the name, as a queue row had ("· Engineer"). */
  tag?: (row: T) => ReactNode;
}): ColumnDef<T, unknown> {
  return {
    id,
    header,
    accessorFn: (r) => name(r),
    enableHiding: false,
    cell: ({ row }) => {
      const who = name(row.original) || "—";
      const t = tag?.(row.original);
      const line = sub?.(row.original);
      return (
        <Group gap={11} wrap="nowrap" style={{ minWidth: 0 }}>
          <Avatar seed={who} size={30}>
            {initials(who)}
          </Avatar>
          <Box style={{ minWidth: 0 }}>
            <Text fz={13.5} fw={600} truncate c="var(--bb-ink)">
              {who}
              {t ? (
                <Text span fz={12.5} fw={400} c="var(--bb-dim)">
                  {" · "}
                  {t}
                </Text>
              ) : null}
            </Text>
            {line ? (
              <Text fz={12} c="var(--bb-dim)" truncate>
                {line}
              </Text>
            ) : null}
          </Box>
        </Group>
      );
    },
  };
}

/** Two lines: a leading statement and the detail under it. */
export function twoLineColumn<T>({
  id,
  header,
  title,
  sub,
  sortValue,
}: {
  id: string;
  header: string;
  title: (row: T) => ReactNode;
  sub?: (row: T) => ReactNode;
  /** What the column sorts and searches by; defaults to the title's text. */
  sortValue?: (row: T) => string | number;
}): ColumnDef<T, unknown> {
  return {
    id,
    header,
    accessorFn: (r) => sortValue?.(r) ?? String(title(r) ?? ""),
    cell: ({ row }) => {
      const s = sub?.(row.original);
      return (
        <Box style={{ minWidth: 0 }}>
          <Text fz={13} c="var(--bb-text)" truncate>
            {title(row.original) ?? "—"}
          </Text>
          {s ? (
            <Text fz={12} c="var(--bb-dim)" truncate>
              {s}
            </Text>
          ) : null}
        </Box>
      );
    },
  };
}

/** A state as a tone chip, sortable by its words. */
export function chipColumn<T>({
  id,
  header,
  label,
  tone,
}: {
  id: string;
  header: string;
  label: (row: T) => string | null | undefined;
  tone: (row: T) => DeskTone;
}): ColumnDef<T, unknown> {
  return {
    id,
    header,
    accessorFn: (r) => label(r) ?? "",
    cell: ({ row }) => {
      const l = label(row.original);
      return l ? <ToneChip tone={tone(row.original)}>{l}</ToneChip> : <Text c="dimmed">—</Text>;
    },
  };
}

/** A date, with how long ago it was under it; sorts by the instant. */
export function whenColumn<T>({
  id,
  header,
  at,
}: {
  id: string;
  header: string;
  at: (row: T) => string | null | undefined;
}): ColumnDef<T, unknown> {
  return {
    id,
    header,
    accessorFn: (r) => at(r) ?? "",
    cell: ({ row }) => {
      const v = at(row.original);
      if (!v) return <Text c="dimmed">—</Text>;
      return (
        <Box>
          <Text fz={13} c="var(--bb-text)">
            {formatDate(v)}
          </Text>
          <Text fz={11.5} c="var(--bb-dim)">
            {formatRelative(v)}
          </Text>
        </Box>
      );
    },
  };
}

/**
 * A magnitude in a tone, right-aligned, with its note under it: "12d · past its
 * SLA", "Rp 4.2m · 3 claims". Sorts by the number behind it.
 */
export function magnitudeColumn<T>({
  id,
  header,
  value,
  sortValue,
  note,
  tone,
}: {
  id: string;
  header: string;
  value: (row: T) => ReactNode;
  sortValue: (row: T) => number;
  note?: (row: T) => ReactNode;
  tone?: (row: T) => DeskTone | undefined;
}): ColumnDef<T, unknown> {
  const COLOR: Record<DeskTone, string> = {
    neutral: "var(--bb-ink)",
    accent: "var(--bb-ink)",
    good: "var(--bb-good)",
    warn: "var(--bb-warn)",
    crit: "var(--bb-bad)",
  };
  return {
    id,
    header,
    accessorFn: (r) => sortValue(r),
    cell: ({ row }) => {
      const t = tone?.(row.original) ?? "neutral";
      const n = note?.(row.original);
      return (
        <Box ta="right">
          <Text fz={14} fw={600} ff="var(--bb-mono)" c={COLOR[t]}>
            {value(row.original)}
          </Text>
          {n ? (
            <Text fz={11.5} c={t === "crit" ? "var(--bb-bad)" : "var(--bb-dim)"}>
              {n}
            </Text>
          ) : null}
        </Box>
      );
    },
  };
}
