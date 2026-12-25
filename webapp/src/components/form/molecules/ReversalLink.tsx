import { Badge, Group, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { relationTargetOf } from "@/crud/relations";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { ReferenceValue } from "./ReferenceValue";

/**
 * A document and its reversal, in both directions.
 *
 * `Journal`, `Ledger` and `AccountingPost` (which spells the fields
 * `reverses_post_id` / `reversed_by_post_id`). A reversed document must announce
 * itself — reading a journal without noticing it was reversed is how a reconciliation
 * goes wrong — so a banner takes precedence over the links.
 *
 * Read-only. Slots: `reverses`, `reversed_by`, `reversed_at`, `reason`, `auto`,
 * `auto_date`.
 */
export function ReversalLink({ control, bind, descriptor }: CrudMoleculeProps) {
  const t = useT();
  const [reverses, reversedBy, reversedAt, reason, auto, autoDate] = useWatch({
    control,
    name: [
      bind.reverses ?? "",
      bind.reversed_by ?? "",
      bind.reversed_at ?? "",
      bind.reason ?? "",
      bind.auto ?? "",
      bind.auto_date ?? "",
    ],
  }) as unknown[];

  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const isReversed = Boolean(str(reversedBy) || str(reversedAt));
  const isReversal = Boolean(str(reverses));
  if (!isReversed && !isReversal && auto !== true) return null;

  return (
    <Stack gap={4}>
      {isReversed && (
        <Group gap="xs" wrap="nowrap">
          <Badge color="red" variant="light">
            {t("inputs.reversal.reversed")}
          </Badge>
          {str(reversedAt) && (
            <Text size="xs" c="dimmed" title={formatDateTime(str(reversedAt) as string)}>
              {formatRelative(str(reversedAt) as string)}
            </Text>
          )}
        </Group>
      )}
      {str(reversedBy) && bind.reversed_by && (
        <Group gap="xs" wrap="nowrap">
          <Text size="xs" c="dimmed" w={90}>
            {t("inputs.reversal.reversedBy")}
          </Text>
          <ReferenceValue
            resource={relationTargetOf(descriptor, bind.reversed_by)}
            id={str(reversedBy)}
          />
        </Group>
      )}
      {isReversal && bind.reverses && (
        <Group gap="xs" wrap="nowrap">
          <Text size="xs" c="dimmed" w={90}>
            {t("inputs.reversal.reverses")}
          </Text>
          <ReferenceValue
            resource={relationTargetOf(descriptor, bind.reverses)}
            id={str(reverses)}
          />
        </Group>
      )}
      {str(reason) && (
        <Text size="xs" c="dimmed">
          {str(reason)}
        </Text>
      )}
      {auto === true && (
        <Text size="xs" c="dimmed">
          {str(autoDate)
            ? t("inputs.reversal.autoOn", { date: formatDateTime(str(autoDate) as string) })
            : t("inputs.reversal.auto")}
        </Text>
      )}
    </Stack>
  );
}
