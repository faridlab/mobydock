import { Group, Text } from "@mantine/core";
import { IconCloudUpload, IconWifiOff } from "@tabler/icons-react";
import { useT } from "@/lib/i18n";

/**
 * The count of moves kept on the device for the signal ("Waiting for signal (2)"), or "Sending (2)" while the queue is
 * sending them. Nothing at zero. A screen that keeps moves (`useOfflineQueue`) puts it where the person will see it;
 * it never covers the shell.
 */
export function OfflineQueueBadge({
  count,
  sending = false,
  className,
}: {
  count: number;
  /** The queue is sending now (`OfflineQueueView.flushing`). */
  sending?: boolean;
  className?: string;
}) {
  const t = useT();
  if (count <= 0) return null;

  return (
    <Group
      className={className}
      data-offline-queue
      aria-live="polite"
      gap={6}
      wrap="nowrap"
      px="sm"
      py={4}
      style={{
        display: "inline-flex",
        borderRadius: 999,
        background: "var(--mantine-color-yellow-light)",
        color: "var(--mantine-color-yellow-light-color)",
      }}
    >
      {sending ? <IconCloudUpload size={16} /> : <IconWifiOff size={16} />}
      <Text size="sm" fw={500}>
        {t(sending ? "shell.queue.sending" : "shell.queue.waiting", { count })}
      </Text>
    </Group>
  );
}
