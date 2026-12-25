import { Box, Button, Group, Stack, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { RelativeTime } from "@/components/RelativeTime";
import { defaultCell } from "@/crud/columns";
import { fieldLabel } from "@/crud/fieldLabels";
import { deriveFields } from "@/crud/introspect";
import { relationTargetOf } from "@/crud/relations";
import type { AnyResourceDescriptor, FieldMeta } from "@/crud/types";
import { useUndoAction } from "@/crud/undoFeedback";
import { livingEntriesFor, type UndoEntry, useUndoJournal } from "@/crud/undoJournal";
import { useT } from "@/lib/i18n";
import { ReferenceValue } from "./form/molecules/ReferenceValue";
import { Eyebrow, Panel } from "./primitives";

/**
 * What this browser changed about this record in the last hour, and the way back.
 *
 * The save confirmation already offers an undo, but it is gone in seconds — and a
 * wrong value is usually noticed later than that, by reading the record. So the
 * same offer lives here, where someone re-reading the screen will look.
 *
 * It shows this browser's own edits and no one else's, because that is all the
 * journal can honestly know (see `undoJournal.ts`). Nothing is shown when there is
 * nothing to undo, so a record nobody has touched carries no empty block.
 *
 * The hour is measured when the block renders. An entry that ages out while the
 * screen sits open therefore lingers until something re-renders — harmless, since
 * `useRevert` re-checks the window before it writes and refuses a stale one.
 */

/** One value as the record screen would show it — a reference as the record it
 *  names, everything else the way its column is formatted. */
function Value({
  descriptor,
  field,
  meta,
  value,
}: {
  descriptor: AnyResourceDescriptor;
  field: string;
  meta?: FieldMeta;
  value: unknown;
}) {
  const target = relationTargetOf(descriptor, field);
  if (target && typeof value === "string" && value !== "")
    return <ReferenceValue resource={target} id={value} />;
  if (!meta) return <Text fz={13}>{value == null || value === "" ? "—" : String(value)}</Text>;
  return <Text fz={13}>{defaultCell(meta, value, undefined, undefined, descriptor)}</Text>;
}

function EntryRows({
  entry,
  descriptor,
  metas,
}: {
  entry: UndoEntry;
  descriptor: AnyResourceDescriptor;
  metas: Record<string, FieldMeta>;
}) {
  return (
    <Stack gap={6}>
      {Object.entries(entry.changes).map(([field, change]) => (
        <Group key={field} gap={10} wrap="nowrap" align="center">
          <Text fz={12} c="var(--bb-dim)" w={130} style={{ flexShrink: 0 }}>
            {fieldLabel(descriptor, field)}
          </Text>
          <Value descriptor={descriptor} field={field} meta={metas[field]} value={change.before} />
          <Text fz={12} c="var(--bb-faint)">
            →
          </Text>
          <Value descriptor={descriptor} field={field} meta={metas[field]} value={change.after} />
        </Group>
      ))}
    </Stack>
  );
}

export function RecentChanges({
  descriptor,
  recordId,
}: {
  descriptor: AnyResourceDescriptor;
  recordId: string;
}) {
  // The whole list is selected (a stable reference) and narrowed here; selecting a
  // filtered array would hand React a new one every read and re-render forever.
  const entries = useUndoJournal((s) => s.entries);
  const mine = useMemo(
    () => livingEntriesFor(entries, descriptor.name, recordId, Date.now()),
    [entries, descriptor.name, recordId],
  );
  const undo = useUndoAction(descriptor);
  const tr = useT();
  const [busy, setBusy] = useState<string | null>(null);

  const metas = useMemo(() => {
    const out: Record<string, FieldMeta> = {};
    for (const f of deriveFields(descriptor.schema.entity ?? descriptor.schema.update))
      out[f.name] = f;
    return out;
  }, [descriptor]);

  if (!mine.length) return null;

  return (
    <Panel p="16px 22px" mt={14}>
      <Group justify="space-between" align="center" mb={10}>
        <Eyebrow>{tr("record.recent.title")}</Eyebrow>
        <Text fz={11} c="var(--bb-faint)">
          {tr("record.recent.hint")}
        </Text>
      </Group>
      <Stack gap={14}>
        {mine.map((entry) => (
          <Box key={entry.id}>
            <Group justify="space-between" align="flex-start" gap={12} wrap="nowrap" mb={6}>
              <RelativeTime at={new Date(entry.at)} fz={12} c="var(--bb-dim)" />
              <Button
                size="compact-xs"
                variant="default"
                loading={busy === entry.id}
                onClick={async () => {
                  setBusy(entry.id);
                  try {
                    await undo(entry);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {tr("actions.undo.revert")}
              </Button>
            </Group>
            <EntryRows entry={entry} descriptor={descriptor} metas={metas} />
          </Box>
        ))}
      </Stack>
    </Panel>
  );
}
