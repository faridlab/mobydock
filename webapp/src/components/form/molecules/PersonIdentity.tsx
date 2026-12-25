import { SimpleGrid, Stack } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import { renderField } from "@/crud/fieldRegistry";
import type { CrudMoleculeProps } from "@/crud/types";
import { RHFTextInput } from "../inputs";

/**
 * Who a person is: their name, and the demographic details that go with it.
 *
 * Four entities — `Employee` binds every slot; `Party`, `Candidate` and `Profile` bind
 * names alone. The demographic block must therefore collapse entirely rather than
 * render a row of empty inputs, which is the behaviour a fixed layout would give.
 *
 * On `Party` the whole group is further gated by `party_kind` (person vs organization),
 * which `fieldGroups` cannot yet express — see docs/plan/ui/01-organization.md.
 *
 * Slots: `first_name` (required), `last_name`, `middle_name`, `birth_place`,
 * `birth_date`, `gender`, `marital_status`, `blood_type`, `religion`.
 */
const DEMOGRAPHIC = [
  "birth_place",
  "birth_date",
  "gender",
  "marital_status",
  "blood_type",
  "religion",
] as const;

export function PersonIdentity({ control, bind, metas, disabled, descriptor }: CrudMoleculeProps) {
  const names = [bind.first_name, bind.middle_name, bind.last_name].filter(Boolean) as string[];
  const demo = DEMOGRAPHIC.map((slot) => bind[slot]).filter(Boolean) as string[];
  if (!names.length) return null;

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: names.length }} spacing="md">
        {names.map((name) => (
          <RHFTextInput
            key={name}
            control={control}
            name={name}
            label={fieldLabel(descriptor, name)}
            disabled={disabled}
          />
        ))}
      </SimpleGrid>
      {demo.length > 0 && (
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
          {demo.map((name) => {
            const meta = metas[name];
            // Fall back to the engine's own field renderer so an enum stays a select
            // and a date stays a date picker, without restating that table here.
            return meta ? (
              <div key={name}>
                {renderField({
                  control,
                  name,
                  label: fieldLabel(descriptor, name),
                  meta,
                  disabled,
                })}
              </div>
            ) : null;
          })}
        </SimpleGrid>
      )}
    </Stack>
  );
}
