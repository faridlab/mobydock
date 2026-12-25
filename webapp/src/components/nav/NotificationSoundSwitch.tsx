import { Group, Switch, Text } from "@mantine/core";
import { useT } from "@/lib/i18n";
import {
  playNotificationSound,
  setNotificationSound,
  useNotificationSound,
} from "@/lib/notificationSound";

/**
 * The switch for the optional notification sound, for a product to place where its settings live (a section of
 * the account or preferences page). Off until switched on; the choice is kept in this browser. Turning it on
 * plays the chime once, so the person hears what they asked for.
 */
export function NotificationSoundSwitch() {
  const t = useT();
  const on = useNotificationSound();
  return (
    <Group
      justify="space-between"
      wrap="nowrap"
      align="flex-start"
      gap="md"
      data-notification-sound
    >
      <div style={{ minWidth: 0 }}>
        <Text size="sm" fw={500} id="bb-notification-sound-label">
          {t("shell.notificationSound.label")}
        </Text>
        <Text size="xs" c="dimmed" id="bb-notification-sound-hint">
          {t("shell.notificationSound.hint")}
        </Text>
      </div>
      <Switch
        checked={on}
        aria-labelledby="bb-notification-sound-label"
        aria-describedby="bb-notification-sound-hint"
        onChange={(event) => {
          const next = event.currentTarget.checked;
          setNotificationSound(next);
          if (next) playNotificationSound({ force: true });
        }}
      />
    </Group>
  );
}
