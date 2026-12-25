import { Progress, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import type { CrudMoleculeProps } from "@/crud/types";
import { useT } from "@/lib/i18n";

/**
 * A byte count in units a person can read, optionally against a limit.
 *
 * Ten entities in the file subsystem store raw byte integers — `StoredFile`,
 * `FileVersion`, `Bucket`, `UserQuota`, `Thumbnail`, `ContentHash`, `AccessLog`,
 * `UploadSession`, `MailAttachment`, `AnalyticsReport`. "8493466" tells a reader
 * nothing; "8.1 MB" does.
 *
 * Where a `limit` is bound it doubles as a consumption meter — `UserQuota` binds
 * `used_bytes` against `limit_bytes`.
 *
 * Slots: `bytes` (required), `limit`.
 */

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];

/** Binary units (1024), which is what a storage backend reports. */
export function formatBytes(bytes: unknown): string | undefined {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return undefined;
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < UNITS.length - 1) {
    n /= 1024;
    i += 1;
  }
  // Whole bytes never need a decimal; larger units read better with one.
  return `${i === 0 ? n : n.toFixed(n < 10 ? 1 : 0)} ${UNITS[i]}`;
}

export function ByteSize({ control, bind }: CrudMoleculeProps) {
  const t = useT();
  const [bytes, limit] = useWatch({
    control,
    name: [bind.bytes ?? "", bind.limit ?? ""],
  }) as unknown[];

  const used = formatBytes(bytes);
  if (!used) return null;
  const cap = formatBytes(limit);
  const pct =
    typeof bytes === "number" && typeof limit === "number" && limit > 0
      ? Math.min(100, (bytes / limit) * 100)
      : undefined;

  return (
    <Stack gap={4}>
      <Text size="sm" title={t("inputs.bytes.exact", { bytes: String(bytes) })}>
        {cap ? t("inputs.bytes.ofCap", { used, cap }) : used}
      </Text>
      {pct !== undefined && (
        <Progress value={pct} size="sm" color={pct >= 90 ? "red" : pct >= 75 ? "yellow" : "blue"} />
      )}
    </Stack>
  );
}
