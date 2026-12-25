import { Stack, Text, Timeline } from "@mantine/core";
import { useMemo } from "react";
import { useWatch } from "react-hook-form";
import { ActorName } from "@/components/ActorName";
import { humanize } from "@/crud/introspect";
import type { CrudMoleculeProps } from "@/crud/types";
import { formatDateTime, formatRelative } from "@/lib/format";

/**
 * The sequence of things that happened to a document, and who did them.
 *
 * Eight entities carry two or more `X_at` + `X_by` pairs. `Journal` carries FIVE —
 * submitted, approved, rejected, posted, voided — which is sixteen of its fifty
 * fields once the reasons are counted. As inputs they dominate the form; as a
 * timeline they are one read-only block.
 *
 * Never editable: these are recorded by the backend as transitions occur.
 *
 * Binding is by convention rather than fixed slots — every `<event>_at` in `bind`
 * pairs with `<event>_by` and `<event>_reason` when those are also bound, so an
 * entity declares its own events:
 *   bind: { submitted_at: "submitted_at", submitted_by: "submitted_by", … }
 */

export interface TimelineEvent {
  label: string;
  at: string;
  by: string | undefined;
  reason: string | undefined;
}

/** Pair up `<event>_at` / `_by` / `_reason` values and drop events that never happened. */
export function timelineEvents(
  bind: Record<string, string>,
  values: Record<string, unknown>,
): TimelineEvent[] {
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return Object.keys(bind)
    .filter((slot) => slot.endsWith("_at"))
    .flatMap<TimelineEvent>((slot) => {
      const base = slot.slice(0, -3);
      const at = str(values[bind[slot]]);
      if (!at) return [];
      return [
        {
          label: humanize(base),
          at,
          by: str(values[bind[`${base}_by`] ?? ""]),
          reason: str(values[bind[`${base}_reason`] ?? ""]),
        },
      ];
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function LifecycleTimeline({ control, bind }: CrudMoleculeProps) {
  const names = useMemo(() => [...new Set(Object.values(bind))], [bind]);
  const watched = useWatch({ control, name: names }) as unknown[];
  const values = useMemo(
    () => Object.fromEntries(names.map((n, i) => [n, watched?.[i]])),
    [names, watched],
  );
  const events = timelineEvents(bind, values);
  if (!events.length) return null;

  return (
    <Timeline active={events.length - 1} bulletSize={12} lineWidth={2}>
      {events.map((e) => (
        <Timeline.Item key={e.label} title={<Text size="sm">{e.label}</Text>}>
          <Stack gap={0}>
            <Text size="xs" c="dimmed" title={formatDateTime(e.at)}>
              {formatRelative(e.at)}
              {e.by ? (
                <>
                  {" · "}
                  <ActorName id={e.by} />
                </>
              ) : (
                ""
              )}
            </Text>
            {e.reason && (
              <Text size="xs" c="dimmed">
                {e.reason}
              </Text>
            )}
          </Stack>
        </Timeline.Item>
      ))}
    </Timeline>
  );
}
