import { SimpleGrid } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import { renderField } from "@/crud/fieldRegistry";
import { relationTargetOf } from "@/crud/relations";
import type { CrudMoleculeProps } from "@/crud/types";

/**
 * Where someone sits in the organisation: department, position, level, manager, branch.
 *
 * `Employment` binds all five; `JobRequisition` binds only department and position.
 * (`JournalLine` and `Ledger` also carry a `department_id`, but as an ANALYTIC
 * dimension on a posting — not an org assignment — so they do not use this.)
 *
 * Position options are filtered by the chosen department: the engine's existing
 * cascading-reference machinery does that, so this declares the dependency rather
 * than reimplementing the filter.
 *
 * Slots: `department`, `position`, `level`, `manager`, `branch`.
 */
const ORDER = ["branch", "department", "position", "level", "manager"] as const;

/** Position is meaningful only within a department, so it waits for one. */
const DEPENDS_ON: Partial<Record<(typeof ORDER)[number], (typeof ORDER)[number]>> = {
  position: "department",
};

export function OrgAssignment({ control, bind, metas, descriptor, disabled }: CrudMoleculeProps) {
  const slots = ORDER.filter((s) => bind[s] && metas[bind[s]]);
  if (!slots.length) return null;

  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
      {slots.map((slot) => {
        const name = bind[slot];
        const parentSlot = DEPENDS_ON[slot];
        const dependsOn = parentSlot ? bind[parentSlot] : undefined;
        const resource = relationTargetOf(descriptor, name);
        return (
          <div key={name}>
            {renderField({
              control,
              name,
              label: fieldLabel(descriptor, name),
              meta: metas[name],
              disabled,
              relation: resource ? { resource, labelField: "name", dependsOn } : undefined,
            })}
          </div>
        );
      })}
    </SimpleGrid>
  );
}
