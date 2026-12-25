import { Button, Menu } from "@mantine/core";
import { IconChevronDown, IconDownload } from "@tabler/icons-react";
import { useState } from "react";
import { getErrorMessage } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { useToast } from "../toastStore";
import { ExportFailed, ExportTimeout, type QueuedExport, runQueuedExport } from "./queuedExport";

/** One file a report can be exported as. */
export interface ExportChoice {
  key: string;
  label: string;
}

/**
 * The "Export" control of a report page. With one choice it is a button; with several, a menu of them. A choice
 * queues the file (`start`), the control waits while the service makes it (`status`) and saves it when it is done
 * (`save`), saying so in a toast if it cannot. The product supplies the three calls; nothing here knows a service.
 */
export function ReportExport({
  choices,
  disabled,
  ...spec
}: QueuedExport & { choices: readonly ExportChoice[]; disabled?: boolean }) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const run = async (key: string) => {
    setBusy(true);
    try {
      await runQueuedExport(key, spec);
    } catch (error) {
      if (error instanceof ExportTimeout) {
        toast(t("shell.report.exportSlow"));
      } else {
        const reason = error instanceof ExportFailed ? error.message : getErrorMessage(error, "");
        toast(
          reason ? t("shell.report.exportFailedWhy", { reason }) : t("shell.report.exportFailed"),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  if (choices.length === 0) return null;
  const only = choices[0];
  if (choices.length === 1 && only) {
    return (
      <Button
        variant="default"
        leftSection={<IconDownload size={16} stroke={1.8} />}
        loading={busy}
        disabled={disabled}
        onClick={() => void run(only.key)}
      >
        {t("shell.report.export")}
      </Button>
    );
  }
  return (
    <Menu position="bottom-end" withinPortal disabled={busy || disabled}>
      <Menu.Target>
        <Button
          variant="default"
          leftSection={<IconDownload size={16} stroke={1.8} />}
          rightSection={<IconChevronDown size={14} stroke={1.8} />}
          loading={busy}
          disabled={disabled}
        >
          {t("shell.report.export")}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {choices.map((choice) => (
          <Menu.Item key={choice.key} onClick={() => void run(choice.key)}>
            {choice.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
