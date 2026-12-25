import { ActionIcon, Menu } from "@mantine/core";
import {
  IconDotsVertical,
  IconEyeOff,
  IconSortAscending,
  IconSortDescending,
  IconX,
} from "@tabler/icons-react";
import type { Header, Table } from "@tanstack/react-table";
import { useState } from "react";
import type { ColumnFilterMeta } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { ColumnFilterEditor } from "./ColumnFilterEditor";

/**
 * Per-column header control — a single kebab (⋮) menu, styled like the list's
 * date-range dropdown: sort + hide as items, with the column's filter editor at
 * the bottom. Collapsing sort/hide/filter into one trigger keeps the header from
 * carrying a row of icons per column.
 *
 * The filter inputs render inline (withinPortal:false, see ColumnFilterEditor) so
 * interacting with them isn't read as an outside-click that would close the Menu.
 */
export function ColumnHeaderMenu<T>({
  header,
  enableMultiSort,
}: {
  header: Header<T, unknown>;
  table: Table<T>;
  enableMultiSort?: boolean;
}) {
  const t = useT();
  const col = header.column;
  const fieldMeta = col.columnDef.meta?.fieldMeta as ColumnFilterMeta | undefined;
  const canFilter = col.getCanFilter() && !!fieldMeta;
  const canSort = col.getCanSort();
  const canHide = col.getCanHide();
  const isFiltered = col.getIsFiltered();
  const [opened, setOpened] = useState(false);

  if (!canSort && !canFilter && !canHide) return null;

  return (
    <Menu
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      withinPortal
      shadow="md"
      width={270}
    >
      <Menu.Target>
        <ActionIcon
          // Shown on header hover (tokens.css); a filtered or open menu stays in view.
          className="bb-colmenu"
          data-active={isFiltered || opened || undefined}
          variant={isFiltered ? "light" : "subtle"}
          color={isFiltered ? "brand" : "gray"}
          size="sm"
          aria-label={t("table.column.options")}
          onClick={(e) => e.stopPropagation()}
        >
          <IconDotsVertical size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
        {canSort && (
          <>
            <Menu.Item
              leftSection={<IconSortAscending size={14} />}
              onClick={() => col.toggleSorting(false, enableMultiSort)}
            >
              {t("table.sort.asc")}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconSortDescending size={14} />}
              onClick={() => col.toggleSorting(true, enableMultiSort)}
            >
              {t("table.sort.desc")}
            </Menu.Item>
            {col.getIsSorted() && (
              <Menu.Item leftSection={<IconX size={14} />} onClick={() => col.clearSorting()}>
                {t("table.sort.clear")}
              </Menu.Item>
            )}
          </>
        )}

        {canHide && (
          <>
            {canSort && <Menu.Divider />}
            <Menu.Item
              leftSection={<IconEyeOff size={14} />}
              onClick={() => col.toggleVisibility(false)}
            >
              {t("table.column.hide")}
            </Menu.Item>
          </>
        )}

        {canFilter && fieldMeta && (
          <>
            <Menu.Divider />
            <Menu.Label>{t("common.filter")}</Menu.Label>
            <ColumnFilterEditor column={col} meta={fieldMeta} onApply={() => setOpened(false)} />
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
