import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { relationTargetOf } from "@/crud/relations";
import type { CrudMoleculeProps } from "@/crud/types";
import { type MessageKey, useT } from "@/lib/i18n";
import { ReferenceValue } from "./ReferenceValue";

/**
 * A move through the organisation, shown as before → after.
 *
 * `Promotion` is the request and `EmploymentHistory` the record it produces; the two
 * carry an identical six-field block (position / level / department, each `_from` and
 * `_to`), so one component serves both. Read-only on `EmploymentHistory`, which is an
 * audit trail.
 *
 * Twelve separate reference pickers say nothing; three rows of "from → to" say what
 * actually changed, and rows where nothing changed are dropped.
 *
 * Slots: `position_from`/`position_to`, `level_from`/`level_to`,
 * `department_from`/`department_to`.
 */
const PAIRS = ["position", "level", "department"] as const;

/** The words each axis shows. */
const AXIS: Record<(typeof PAIRS)[number], MessageKey> = {
  position: "inputs.org.position",
  level: "inputs.org.level",
  department: "inputs.org.department",
};

export function OrgTransition({ control, bind, descriptor }: CrudMoleculeProps) {
  const t = useT();
  const names = PAIRS.flatMap((p) => [bind[`${p}_from`] ?? "", bind[`${p}_to`] ?? ""]);
  const values = useWatch({ control, name: names }) as unknown[];

  const rows = PAIRS.map((p, i) => {
    const fromName = bind[`${p}_from`];
    const toName = bind[`${p}_to`];
    const from = values?.[i * 2];
    const to = values?.[i * 2 + 1];
    // Nothing moved on this axis — a promotion rarely changes all three.
    if (!fromName && !toName) return null;
    if (!from && !to) return null;
    return { axis: p, fromName, toName, from, to };
  }).filter(Boolean) as {
    axis: (typeof PAIRS)[number];
    fromName?: string;
    toName?: string;
    from: unknown;
    to: unknown;
  }[];

  if (!rows.length) return null;

  return (
    <Stack gap="xs">
      {rows.map((r) => (
        <SimpleGrid key={r.axis} cols={{ base: 1, sm: 3 }} spacing="xs">
          <Text size="sm" fw={500} tt="capitalize">
            {t(AXIS[r.axis])}
          </Text>
          <Group gap={6} wrap="nowrap">
            <ReferenceValue
              resource={r.fromName ? relationTargetOf(descriptor, r.fromName) : undefined}
              id={r.from}
            />
          </Group>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" c="dimmed">
              →
            </Text>
            <ReferenceValue
              resource={r.toName ? relationTargetOf(descriptor, r.toName) : undefined}
              id={r.to}
            />
          </Group>
        </SimpleGrid>
      ))}
    </Stack>
  );
}
