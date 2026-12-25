import { Text } from "@mantine/core";
import { valueLabel } from "@/lib/valueLabel";
import { StatusPill } from "../primitives";
import { toneOf } from "../theme/tone";

/** A field whose enum is a state a record moves through (`status`, `row_status`, `state`). */
export const isStateField = (name: string): boolean =>
  /^(status|state)$|_(status|state)$/.test(name);

/**
 * A state on a list row: a soft chip in the state's tone, a dot and the state
 * in words. An empty state reads as a quiet dash. `label` stands in for the
 * generic wording where the field has its own; `resource` (its name) reads the
 * tones a product set for that resource's states.
 */
export const stateWord = (v: unknown, label?: string, resource?: string) => {
  if (v == null || v === "") return <Text c="var(--bb-faintest)">—</Text>;
  // The tone is read from the raw value, which the label may have reworded.
  return <StatusPill status={label ?? valueLabel(v)} tone={toneOf(String(v), resource)} />;
};

/** Any other enum on a list row: the value in words, no colour. */
export const plainWord = (v: unknown) => (
  <Text fz={13} c={v == null || v === "" ? "var(--bb-faintest)" : undefined}>
    {v == null || v === "" ? "—" : valueLabel(v)}
  </Text>
);
