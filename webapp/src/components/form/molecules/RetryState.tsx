import { Group, Progress, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";

/**
 * How many times a job has tried, how many it may, and why it last failed.
 *
 * Six entities across two pillars carry it — `AccountingPost` in Finance, plus
 * `ProcessingJob`, `BulkOperation`, `Workflow`, `WorkflowStep` and
 * `WorkflowActionExecution` in Platform. It is the first thing anyone looks at when a
 * post or a job did not land, so the error belongs on screen rather than behind a
 * console query.
 *
 * Read-only. Slots: `count`, `max`, `next_at`, `error_code`, `error_message`.
 */
export function RetryState({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [count, max, nextAt, code, message] = useWatch({
    control,
    name: [
      bind.count ?? "",
      bind.max ?? "",
      bind.next_at ?? "",
      bind.error_code ?? "",
      bind.error_message ?? "",
    ],
  }) as unknown[];

  const n = typeof count === "number" ? count : undefined;
  const m = typeof max === "number" ? max : undefined;
  const exhausted = n !== undefined && m !== undefined && m > 0 && n >= m;
  const msg = typeof message === "string" && message ? message : undefined;
  if (n === undefined && !msg) return null;

  return (
    <Stack gap={4}>
      {n !== undefined && (
        <Group gap="xs" wrap="nowrap">
          <Text size="sm">
            {m !== undefined
              ? t("inputs.retry.attemptOf", { n, max: m })
              : t("inputs.retry.attempts", { count: n })}
          </Text>
          {m !== undefined && m > 0 && (
            <Progress
              value={Math.min(100, (n / m) * 100)}
              color={exhausted ? "red" : "blue"}
              w={120}
              size="sm"
            />
          )}
          {exhausted && (
            <Text size="xs" c="red">
              {t("inputs.retry.exhausted")}
            </Text>
          )}
        </Group>
      )}
      {typeof nextAt === "string" && nextAt && (
        <Text size="xs" c="dimmed">
          {t("inputs.retry.next", { when: formatDateTime(nextAt) })}
        </Text>
      )}
      {msg && (
        <Text size="xs" c="red" style={{ wordBreak: "break-word" }}>
          {typeof code === "string" && code ? `${code}: ${msg}` : msg}
        </Text>
      )}
    </Stack>
  );
}
