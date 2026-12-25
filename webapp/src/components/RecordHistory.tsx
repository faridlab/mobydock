import { Box, Group, Stack, Text } from "@mantine/core";
import { shortActor } from "@/components/form/molecules/AuditPanel";
import { ListRow } from "@/components/primitives";
import { RelativeTime } from "@/components/RelativeTime";
import { fieldLabel, type ResourceRef, valueWord } from "@/crud/fieldLabels";
import type { HistoryChange, HistoryEntry } from "@/crud/history";
import { type MessageKey, t, useT } from "@/lib/i18n";
import { valueLabel } from "@/lib/valueLabel";

/**
 * A record's audit trail, read as sentences: who changed which fields, from
 * what to what, and when — the part the lifecycle stamps cannot say.
 */

const VERB: Record<string, MessageKey> = {
  insert: "record.history.created",
  update: "record.history.changed",
  delete: "record.history.deleted",
};

/** What an entry's action reads as: the engine's word for a create, change or delete, else the action itself. */
function verbOf(action: string): string {
  const key = VERB[action];
  return key ? t(key) : valueLabel(action);
}

/** Fields the trail carries on every write that say nothing to a reader. */
const QUIET = new Set([
  "id",
  "updated_at",
  "created_at",
  "metadata",
  "version",
  "row_version",
  "org_unit_id",
]);

/**
 * One line naming what an entry did: the verb for a create or a delete, and
 * for a change the fields it touched, leaving out the ones every write carries.
 */
export function historyHeadline(e: HistoryEntry, resource?: ResourceRef): string {
  if (e.action !== "update") return verbOf(e.action);
  const fields = e.changes
    .filter((c) => !QUIET.has(c.field))
    .map((c) => fieldLabel(resource, c.field));
  return fields.length
    ? t("record.history.changedFields", { fields: fields.join(", ") })
    : verbOf("update");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_VALUE = 80;

/** A value as a person reads it; long ones are cut rather than wrapped. */
function show(v: unknown, resource?: ResourceRef, field?: string): string {
  if (v === null || v === undefined || v === "") return t("record.value.empty");
  if (typeof v === "boolean") return v ? t("record.value.yes") : t("record.value.no");
  // A reference reads as the short id used everywhere else, never a raw uuid.
  if (typeof v === "string" && UUID.test(v)) return v.slice(0, 8);
  if (typeof v === "object") {
    const s = JSON.stringify(v);
    return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
  }
  // A stored choice ("o", "in_progress") reads as words, as the record shows it.
  const s =
    typeof v === "string" && /^[a-z]+(_[a-z]+)*$/.test(v)
      ? valueWord(resource, field, v)
      : String(v);
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
}

function ChangeLine({
  c,
  action,
  resource,
}: {
  c: HistoryChange;
  action: string;
  resource?: ResourceRef;
}) {
  const tr = useT();
  return (
    <Text fz={12.5} c="var(--bb-text)">
      <Text span fw={500}>
        {fieldLabel(resource, c.field)}
      </Text>
      {action === "insert" ? (
        <Text
          span
          c="var(--bb-dim)"
        >{` ${tr("record.history.setTo", { value: show(c.to, resource, c.field) })}`}</Text>
      ) : action === "delete" ? (
        <Text
          span
          c="var(--bb-dim)"
        >{` ${tr("record.history.was", { value: show(c.from, resource, c.field) })}`}</Text>
      ) : (
        <>
          <Text span c="var(--bb-dim)">{` ${show(c.from, resource, c.field)} → `}</Text>
          <Text span>{show(c.to, resource, c.field)}</Text>
        </>
      )}
    </Text>
  );
}

export function RecordHistoryList({
  entries,
  nameOf,
  resource,
}: {
  entries: HistoryEntry[];
  /** The resource the trail is of, so its fields and values read in its own words. */
  resource?: ResourceRef;
  /** Names an actor the trail recorded; without it, a short id. */
  nameOf?: (actor: string) => string;
}) {
  const tr = useT();
  if (entries.length === 0) {
    return (
      <Text fz={13} c="var(--bb-dim)" py={18}>
        {tr("record.history.empty")}
      </Text>
    );
  }
  return (
    <Stack gap={0}>
      {entries.map((e, i) => {
        const shown = e.changes.filter((c) => !QUIET.has(c.field));
        return (
          <ListRow
            key={`${e.at}-${e.action}-${e.changes.map((c) => c.field).join(",")}`}
            first={i === 0}
            py={13}
          >
            <Group gap={14} align="flex-start" wrap="nowrap">
              <Box
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  marginTop: 6,
                  flex: "none",
                  background:
                    e.action === "delete"
                      ? "var(--bb-bad)"
                      : e.action === "insert"
                        ? "var(--bb-good)"
                        : "var(--bb-accent)",
                }}
              />
              <Box style={{ flex: 1, minWidth: 0 }}>
                <Text fz={13.5} fw={500}>
                  {verbOf(e.action)}
                  <Text span fz={12.5} fw={400} c="var(--bb-dim)">
                    {e.actor
                      ? ` · ${tr("record.history.by", {
                          name: nameOf
                            ? nameOf(e.actor)
                            : e.actor === "system"
                              ? tr("record.actor.system")
                              : shortActor(e.actor),
                        })}`
                      : ""}
                  </Text>
                </Text>
                {shown.length ? (
                  <Stack gap={2} mt={4}>
                    {shown.slice(0, 8).map((c) => (
                      <ChangeLine key={c.field} c={c} action={e.action} resource={resource} />
                    ))}
                    {shown.length > 8 ? (
                      <Text fz={12} c="var(--bb-dim)">
                        {tr("record.history.moreFields", { count: shown.length - 8 })}
                      </Text>
                    ) : null}
                  </Stack>
                ) : null}
                {e.reason ? (
                  <Text fz={12} c="var(--bb-dim)" mt={4}>
                    {tr("record.history.because", { reason: e.reason })}
                  </Text>
                ) : null}
              </Box>
              <RelativeTime
                at={e.at}
                fz={12}
                c="var(--bb-dim)"
                style={{ flex: "none", fontVariantNumeric: "tabular-nums" }}
              />
            </Group>
          </ListRow>
        );
      })}
    </Stack>
  );
}
