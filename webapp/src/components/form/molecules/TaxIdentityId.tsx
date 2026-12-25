import { Group } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import type { CrudMoleculeProps } from "@/crud/types";
import { RHFTextInput } from "../inputs";
import { RHFNikInput } from "../NikInput";
import { RHFNpwpInput } from "../NpwpInput";

/**
 * Indonesian statutory identifiers, always presented together as one block.
 *
 * Five entities carry some combination: `Company` (npwp + nib), `Branch` (npwp),
 * `Party` (npwp + nik + vat), `EmployeeTax` (npwp_number), `TaxFilingPeriod` (npwp). Note
 * `EmployeeTax` spells it `npwp_number` while everyone else says `npwp` — the reason
 * the slot is bound rather than matched by name.
 *
 * The format masks already live in the `NpwpInput` and `NikInput` atoms; this exists
 * to keep the grouping and labelling consistent across the five.
 *
 * Slots: `npwp`, `nik`, `nib`, `vat`.
 */
export function TaxIdentityId({ control, bind, disabled, descriptor }: CrudMoleculeProps) {
  const slots = [
    { name: bind.npwp, Input: RHFNpwpInput },
    { name: bind.nik, Input: RHFNikInput },
    // NIB has no checksum or mask worth enforcing — a plain field is honest.
    { name: bind.nib, Input: RHFTextInput },
    // A VAT number is country-prefixed and formatted per registry, so no single
    // mask fits — the value is shown as entered.
    { name: bind.vat, Input: RHFTextInput },
  ].filter((s): s is { name: string; Input: typeof RHFTextInput } => Boolean(s.name));

  if (!slots.length) return null;
  return (
    <Group align="flex-start" gap="sm" grow wrap="nowrap">
      {slots.map(({ name, Input }) => (
        <Input
          key={name}
          control={control}
          name={name}
          label={fieldLabel(descriptor, name)}
          disabled={disabled}
        />
      ))}
    </Group>
  );
}
