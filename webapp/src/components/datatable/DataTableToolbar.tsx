import { ActionIcon, Checkbox, Menu, ScrollArea, Stack, Tooltip } from "@mantine/core";
import {
  IconBaselineDensityMedium,
  IconBaselineDensitySmall,
  IconCheck,
  IconDotsVertical,
  IconDownload,
} from "@tabler/icons-react";
import type { Table } from "@tanstack/react-table";
import { type ReactNode, useState } from "react";
import { useT } from "@/lib/i18n";
import { exportTableCsv } from "./exportCsv";

export type Density = "comfortable" | "compact";

/**
 * Table toolbar — a single kebab (⋮) menu holding Density, Export CSV and the
 * per-column visibility toggles. Styled after the list's date-range dropdown:
 * one trigger button opening a grouped, labelled menu.
 */
export function DataTableToolbar<T>({
  table,
  density,
  onDensityChange,
  exportName,
  showColumns,
}: {
  table: Table<T>;
  density: Density;
  onDensityChange: (d: Density) => void;
  exportName: string;
  showColumns: boolean;
}) {
  const t = useT();
  const [opened, setOpened] = useState(false);

  function exportCsv() {
    exportTableCsv(table, exportName);
    setOpened(false);
  }

  const hideableColumns = table.getAllLeafColumns().filter((c) => c.getCanHide());
  const noRows = table.getRowModel().rows.length === 0;

  const densityItem = (value: Density, label: string, icon: ReactNode) => (
    <Menu.Item
      leftSection={icon}
      rightSection={density === value ? <IconCheck size={14} /> : null}
      fw={density === value ? 600 : undefined}
      onClick={() => onDensityChange(value)}
    >
      {label}
    </Menu.Item>
  );

  return (
    <Menu
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      withinPortal
      closeOnItemClick={false}
      shadow="md"
      width={230}
    >
      <Menu.Target>
        <Tooltip label={t("table.options")} withinPortal>
          <ActionIcon variant="subtle" size="lg" aria-label={t("table.options")}>
            <IconDotsVertical size={18} />
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t("table.density")}</Menu.Label>
        {densityItem(
          "comfortable",
          t("table.density.comfortable"),
          <IconBaselineDensityMedium size={16} />,
        )}
        {densityItem("compact", t("table.density.compact"), <IconBaselineDensitySmall size={16} />)}

        <Menu.Divider />
        <Menu.Item leftSection={<IconDownload size={16} />} onClick={exportCsv} disabled={noRows}>
          {t("table.exportCsv")}
        </Menu.Item>

        {showColumns && hideableColumns.length > 0 && (
          <>
            <Menu.Divider />
            <Menu.Label>{t("table.columns")}</Menu.Label>
            <ScrollArea.Autosize mah={260}>
              <Stack gap="xs" px="sm" py={4}>
                {hideableColumns.map((col) => {
                  const label = col.columnDef.header;
                  return (
                    <Checkbox
                      key={col.id}
                      size="sm"
                      variant="filled"
                      radius="xl"
                      checked={col.getIsVisible()}
                      onChange={(e) => col.toggleVisibility(e.currentTarget.checked)}
                      label={typeof label === "string" ? label : col.id}
                    />
                  );
                })}
              </Stack>
            </ScrollArea.Autosize>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
