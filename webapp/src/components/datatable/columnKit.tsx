import { Box, Group, Text } from "@mantine/core";
import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import type { RowHandlers } from "@/crud/columns";
import type { ResourcePermissions } from "@/crud/types";
import { initialsOf } from "@/lib/initials";
import { RowActionsMenu } from "./RowActionsMenu";

/**
 * Column shapes a hand-built list shares with the generated ones, so a desk
 * table and a CRUD table read alike: the lead column is a monogram, a name
 * and a sub-line that opens the record; the last is the same ⋮ row menu.
 */

const _initials = (name: string) => initialsOf(name, "?");

/** The lead column: who or what the row is, and the door to it. */
export function nameColumn<T>({
  id,
  header,
  name,
  sub,
  onOpen,
}: {
  id: string;
  header: string;
  name: (row: T) => string;
  sub?: (row: T) => ReactNode;
  onOpen?: (row: T) => void;
}): ColumnDef<T, unknown> {
  return {
    id,
    header,
    accessorFn: (r) => name(r),
    enableHiding: false,
    cell: ({ row }) => (
      <Group
        gap={11}
        wrap="nowrap"
        style={{ cursor: onOpen ? "pointer" : undefined, minWidth: 0 }}
        onClick={onOpen ? () => onOpen(row.original) : undefined}
      >
        {/* The name and its number, no initials box: the box repeated on
            every row is noise once the name itself is there. */}
        <Box style={{ minWidth: 0 }}>
          <Text fz={13.5} fw={500} truncate>
            {name(row.original)}
          </Text>
          {sub ? (
            <Text fz={12} c="var(--bb-dim)" truncate>
              {sub(row.original)}
            </Text>
          ) : null}
        </Box>
      </Group>
    ),
  };
}

/** A plain value column; `mono` for figures and codes, right-aligned when `num`. */
export function valueColumn<T>({
  id,
  header,
  value,
  render,
  mono = false,
  num = false,
  sortable = true,
}: {
  id: string;
  header: string;
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  mono?: boolean;
  num?: boolean;
  sortable?: boolean;
}): ColumnDef<T, unknown> {
  return {
    id,
    header,
    accessorFn: (r) => value(r) ?? "",
    enableSorting: sortable,
    cell: ({ row }) =>
      render ? (
        render(row.original)
      ) : (
        <Text
          fz={13}
          c="var(--bb-text)"
          ff={mono ? "var(--bb-mono)" : undefined}
          ta={num ? "right" : undefined}
          truncate
        >
          {value(row.original) ?? "—"}
        </Text>
      ),
  };
}

/** The trailing ⋮ column: each handler given becomes a menu item. */
export function actionsColumn<T>(
  handlers: RowHandlers<T>,
  permissions?: ResourcePermissions,
): ColumnDef<T, unknown> {
  return {
    id: "__actions",
    header: "",
    enableSorting: false,
    enableColumnFilter: false,
    enableHiding: false,
    size: 44,
    cell: ({ row }) => (
      <RowActionsMenu row={row.original} handlers={handlers} permissions={permissions} />
    ),
  };
}
