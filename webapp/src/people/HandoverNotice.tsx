import { Alert, Button, Group } from "@mantine/core";
import type { OwnershipTransfer } from "@/lib/api/adapters/types";
import { formatDateTime } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n";

/**
 * One line above the team about a handover that is waiting. To the owner: who was asked, until when, and the way to
 * withdraw it. To the member asked: who is handing the workspace over, and the way to take it.
 */
export function HandoverNotice({
  transfer,
  side,
  onWithdraw,
  onAccept,
  busy,
}: {
  transfer: OwnershipTransfer;
  side: "owner" | "recipient";
  /** The owner's way to withdraw it; absent: not offered. */
  onWithdraw?: () => void;
  onAccept?: () => void;
  busy?: boolean;
}) {
  const t = useT();
  useLocale();
  const until = formatDateTime(transfer.expiresAt);
  return (
    <Alert color="yellow" data-handover={side} role="status">
      <Group justify="space-between" wrap="wrap" gap={8}>
        <span>
          {side === "owner"
            ? t("people.handover.waiting", { name: transfer.to.name, date: until })
            : t("people.handover.incoming", { name: transfer.from.name, date: until })}
        </span>
        {side === "owner" && onWithdraw ? (
          <Button variant="default" size="compact-sm" onClick={onWithdraw} loading={busy}>
            {t("people.handover.withdraw")}
          </Button>
        ) : null}
        {side === "recipient" && onAccept ? (
          <Button size="compact-sm" onClick={onAccept}>
            {t("people.handover.review")}
          </Button>
        ) : null}
      </Group>
    </Alert>
  );
}
