import { Badge, Group, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { ReferenceValue, shortId } from "./ReferenceValue";

/**
 * Where a document stands in its approval workflow.
 *
 * Seven entities: `ApprovalRequest` itself plus `TimeoffRequest`, `TimesheetApproval`,
 * `Promotion`, `JobOffer`, `Expense`, and the accounting documents. These are workflow
 * STATES, not free choices, so the status renders as a badge rather than a select even
 * on an editable form — changing it belongs to an approve/reject action, not a dropdown.
 *
 * Where `request` is bound it links through to the `ApprovalRequest` and its steps.
 *
 * Slots: `status` (required), `approver`, `submitted_at`, `decided_at`, `request`.
 */

/** Terminal states read differently from pending ones; colour follows meaning. */
export function statusColour(status: string): string {
  const s = status.toLowerCase();
  if (/(approved|accepted|posted|done|effective|fulfilled)/.test(s)) return "green";
  if (/(rejected|refused|declined|cancelled|withdrawn|failed|disputed)/.test(s)) return "red";
  if (/(pending|submitted|in_progress|extended|scheduled)/.test(s)) return "blue";
  return "gray";
}

export function ApprovalState({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [status, approver, submittedAt, decidedAt, request] = useWatch({
    control,
    name: [
      bind.status ?? "",
      bind.approver ?? "",
      bind.submitted_at ?? "",
      bind.decided_at ?? "",
      bind.request ?? "",
    ],
  }) as unknown[];

  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const s = str(status);
  if (!s) return null;

  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <Badge color={statusColour(s)} variant="light">
          {s.replace(/_/g, " ")}
        </Badge>
        {str(approver) && (
          <Text size="xs" c="dimmed" title={str(approver)}>
            {shortId(str(approver) as string)}
          </Text>
        )}
      </Group>
      {str(submittedAt) && (
        <Text size="xs" c="dimmed" title={formatDateTime(str(submittedAt) as string)}>
          {t("inputs.approval.submitted", { when: formatRelative(str(submittedAt) as string) })}
        </Text>
      )}
      {str(decidedAt) && (
        <Text size="xs" c="dimmed" title={formatDateTime(str(decidedAt) as string)}>
          {t("inputs.approval.decided", { when: formatRelative(str(decidedAt) as string) })}
        </Text>
      )}
      {str(request) && <ReferenceValue resource="approval-request" id={str(request)} />}
    </Stack>
  );
}
