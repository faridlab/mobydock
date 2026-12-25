import { Group, Progress, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime, formatRelative } from "@/lib/format";
import { type MessageKey, useT } from "@/lib/i18n";

/**
 * How far a long-running job got, and how it went.
 *
 * Eight entities: `BulkOperation`, `Workflow`, `WorkflowExecution`, `WorkflowStep`,
 * `WorkflowActionExecution`, `ProcessingJob`, `ConversionJob`, `UploadSession`.
 * `BulkOperation` binds every slot — total, processed, succeeded, failed, skipped —
 * and rendering those as five separate integers loses the one thing a reader wants:
 * the proportion that failed.
 *
 * Read-only. Slots: `total`, `processed`, `succeeded`, `failed`, `skipped`,
 * `percentage`, `started_at`, `completed_at`, `failed_at`, `estimated_completion`.
 */

/** Percentage from an explicit field, else derived from processed/total. */
export function progressPercent(
  percentage: unknown,
  processed: unknown,
  total: unknown,
): number | undefined {
  if (typeof percentage === "number" && Number.isFinite(percentage))
    return Math.max(0, Math.min(100, percentage));
  if (typeof processed === "number" && typeof total === "number" && total > 0)
    return Math.max(0, Math.min(100, (processed / total) * 100));
  return undefined;
}

export function JobProgress({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [
    total,
    processed,
    succeeded,
    failed,
    skipped,
    percentage,
    startedAt,
    completedAt,
    failedAt,
    eta,
  ] = useWatch({
    control,
    name: [
      bind.total ?? "",
      bind.processed ?? "",
      bind.succeeded ?? "",
      bind.failed ?? "",
      bind.skipped ?? "",
      bind.percentage ?? "",
      bind.started_at ?? "",
      bind.completed_at ?? "",
      bind.failed_at ?? "",
      bind.estimated_completion ?? "",
    ],
  }) as unknown[];

  const pct = progressPercent(percentage, processed, total);
  const num = (v: unknown) => (typeof v === "number" ? v : undefined);
  const counts = [
    ["inputs.job.done", num(succeeded)],
    ["inputs.job.failed", num(failed)],
    ["inputs.job.skipped", num(skipped)],
  ].filter(([, v]) => v !== undefined) as [MessageKey, number][];
  const when = [startedAt, completedAt, failedAt].find((v) => typeof v === "string" && v);
  if (pct === undefined && !counts.length && !when) return null;

  const anyFailed = (num(failed) ?? 0) > 0;
  return (
    <Stack gap={4}>
      {pct !== undefined && (
        <Group gap="xs" wrap="nowrap">
          <Progress
            value={pct}
            size="sm"
            color={anyFailed ? "orange" : "blue"}
            style={{ flex: 1 }}
          />
          <Text size="xs" c="dimmed" w={40} ta="right">
            {Math.round(pct)}%
          </Text>
        </Group>
      )}
      {(counts.length > 0 || num(total) !== undefined) && (
        <Text size="xs" c="dimmed">
          {[
            num(total) !== undefined
              ? t("inputs.job.total", { count: num(total) as number })
              : undefined,
            ...counts.map(([k, v]) => t(k, { count: v })),
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      )}
      {typeof failedAt === "string" && failedAt ? (
        <Text size="xs" c="red" title={formatDateTime(failedAt)}>
          {t("inputs.job.failedAt", { when: formatRelative(failedAt) })}
        </Text>
      ) : typeof completedAt === "string" && completedAt ? (
        <Text size="xs" c="dimmed" title={formatDateTime(completedAt)}>
          {t("inputs.job.completedAt", { when: formatRelative(completedAt) })}
        </Text>
      ) : typeof startedAt === "string" && startedAt ? (
        <Text size="xs" c="dimmed" title={formatDateTime(startedAt)}>
          {t("inputs.job.startedAt", { when: formatRelative(startedAt) })}
          {typeof eta === "string" && eta ? t("inputs.job.due", { when: formatRelative(eta) }) : ""}
        </Text>
      ) : null}
    </Stack>
  );
}
