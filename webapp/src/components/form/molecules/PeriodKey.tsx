import { Group } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import type { CrudMoleculeProps } from "@/crud/types";
import { RHFNumberInput } from "../inputs";

/**
 * A reporting key — a year with a month or quarter — not a date range.
 *
 * Seven entities carry one, under three vocabularies: `fiscal_year`/`fiscal_month`
 * in Finance, `period_year`/`period_month` in Payroll, plain `year`/`month` in
 * Timesheet. It identifies a period rather than measuring one, which is why it is
 * distinct from `period`.
 *
 * Slots: `year` (required), `month`, `quarter`.
 */
export function PeriodKey({ control, bind, disabled, descriptor }: CrudMoleculeProps) {
  const slots = [bind.year, bind.quarter, bind.month].filter(Boolean) as string[];
  if (!bind.year) return null;
  return (
    <Group align="flex-start" gap="sm" grow wrap="nowrap">
      {slots.map((name) => (
        <RHFNumberInput
          key={name}
          control={control}
          name={name}
          label={fieldLabel(descriptor, name)}
          hideControls
          disabled={disabled}
        />
      ))}
    </Group>
  );
}
