import { SimpleGrid, Stack, Text } from "@mantine/core";
import { useMemo } from "react";
import { useWatch } from "react-hook-form";
import { fieldLabel } from "@/crud/fieldLabels";
import { relationTargetOf } from "@/crud/relations";
import type { CrudMoleculeProps } from "@/crud/types";
import { ReferenceValue } from "./ReferenceValue";

/**
 * The accounting linkage on a document: the journal it posted through, the
 * `AccountingPost` record that carried it, and the GL accounts it touched.
 *
 * Twenty-two entities carry some combination of `journal_id`, `accounting_post_id`,
 * `account_id` and named `*_account_id` variants. This is the UI face of the
 * `AccountingPost` posting-contract seam that ten GL producers write through.
 *
 * **Read-only by design.** These are written by the posting engine, not chosen by a
 * user; rendering them as pickers invites edits the backend will reject. Each is shown
 * as its resolved target with a link through — an account reads "1-10100 Cash at Bank",
 * never a uuid.
 *
 * Unlike most molecules this takes no fixed slots: it renders EVERY field the group
 * declares, in order, resolving each one's own target. `PayrollEntry` binds two
 * different accounts (`salary_expense_account_id`, `salary_payable_account_id`) plus a
 * journal and a post, which a fixed slot list could not express.
 */
export function GlLink({ control, fields, descriptor }: CrudMoleculeProps) {
  const names = useMemo(() => fields.map((f) => f.name), [fields]);
  const values = useWatch({ control, name: names }) as unknown[];

  if (!names.length) return null;

  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
      {names.map((name, i) => (
        <Stack key={name} gap={2}>
          <Text size="sm" fw={500}>
            {fieldLabel(descriptor, name)}
          </Text>
          <ReferenceValue resource={relationTargetOf(descriptor, name)} id={values?.[i]} />
        </Stack>
      ))}
    </SimpleGrid>
  );
}
