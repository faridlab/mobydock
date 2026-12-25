import { Group, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { ActorName } from "@/components/ActorName";
import { RelativeTime } from "@/components/RelativeTime";
import type { CrudMoleculeProps } from "@/crud/types";
import { useLocale } from "@/lib/i18n";
import { type MessageKey, t } from "@/lib/i18n/core";

/**
 * Read-only audit trail for a record's `metadata` blob — the created / updated /
 * deleted actor+timestamp triples the server maintains on almost every entity
 * (237 of 240 carry it; `JournalLine`, `ReconciliationItem` and `PiiAccessLog`
 * do not).
 *
 * Never editable: `metadata` is server-managed and is stripped from every payload
 * before submit (see `ResourceFormPage`). This renders what the server recorded,
 * and renders NOTHING when there is nothing recorded — so a create form, where the
 * blob is seeded to `{}`, shows no empty section.
 *
 * Actors are stored as bare uuids. They are shown short-form with the full value on
 * hover; resolving them to user names needs a lookup this component deliberately
 * does not perform, so it stays free of data fetching.
 */

const ROWS: readonly { label: MessageKey; at: string; by: string }[] = [
  { label: "inputs.audit.created", at: "created_at", by: "created_by" },
  { label: "inputs.audit.updated", at: "updated_at", by: "updated_by" },
  { label: "inputs.audit.deleted", at: "deleted_at", by: "deleted_by" },
];

/** A metadata value is only usable if it's a plain object of scalars. */
function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

function asText(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

/** uuid → first segment, enough to recognise without dominating the row. */
export function shortActor(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

/**
 * The rows worth rendering: those whose timestamp is actually present.
 *
 * Where the stamps live depends on the service. A Backbone entity keeps them in its `metadata` audit
 * object; a flat-column entity has them as top-level `created_at` / `updated_at` columns and its `metadata` is a
 * free-form object of the store's own. So a stamp is read from `metadata` first and, when that has none,
 * from the record itself: each service's record shows its history without the other's shape.
 */
export function auditEntries(metadata: unknown, record?: Record<string, unknown>) {
  const rec = asRecord(metadata);
  return ROWS.map(({ label, at, by }) => ({
    label: t(label),
    at: asText(rec?.[at]) ?? asText(record?.[at]),
    by: asText(rec?.[by]) ?? asText(record?.[by]),
  })).filter((r) => r.at !== undefined);
}

/**
 * The rows themselves, from a plain `metadata` value.
 *
 * Split out from the molecule below so a screen can place the audit trail
 * wherever it belongs — the record screen shows it under the record rather than
 * inside it — without standing up a form context just to read what the server
 * recorded.
 */
export function AuditRows({
  metadata,
  record,
}: {
  metadata: unknown;
  /** The record itself, for a service that stamps top-level columns instead of `metadata`. */
  record?: Record<string, unknown>;
}) {
  // The labels are read in the current language, so a language switch redraws them.
  useLocale();
  const entries = auditEntries(metadata, record);
  if (!entries.length) return null;

  return (
    <Stack gap="xs">
      {entries.map((e) => (
        <Group key={e.label} gap="xs" wrap="nowrap">
          <Text size="xs" c="dimmed" w={64} style={{ flexShrink: 0 }}>
            {e.label}
          </Text>
          <RelativeTime at={e.at} size="xs" />
          {e.by && (
            <Text size="xs" c="dimmed" title={e.by}>
              <ActorName id={e.by} />
            </Text>
          )}
        </Group>
      ))}
    </Stack>
  );
}

export function AuditPanel({ control, bind }: CrudMoleculeProps) {
  const metadata = useWatch({ control, name: bind.metadata ?? "metadata" });
  return <AuditRows metadata={metadata} />;
}
