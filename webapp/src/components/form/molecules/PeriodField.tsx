import { Group, Text } from "@mantine/core";
import { useWatch } from "react-hook-form";
import { fieldLabel } from "@/crud/fieldLabels";
import type { CrudMoleculeProps, FieldMeta } from "@/crud/types";
import { useT } from "@/lib/i18n";
import { RHFDateInput, RHFNumberInput, RHFTextInput } from "../inputs";

/**
 * A start and an end that only mean something together.
 *
 * Sixteen entities carry such a pair and they spell it EIGHT different ways —
 * `start_date`/`end_date`, `date_start`/`date_end`, `date_from`/`date_to`,
 * `valid_from`/`valid_to`, `join_date`/`end_join_date`, `notice_date`/
 * `last_working_day`, `start_year`/`end_year`, `from_date`/`to_date`. No component
 * could recognise that by name, which is exactly why a molecule binds slots instead:
 * `bind: { from: "date_start", to: "date_end" }`.
 *
 * Granularity follows the bound field's schema kind, so the same component serves
 * `EmployeeEducation` (integer years), `Attendance` (times) and `Delegation` (dates).
 *
 * Slots: `from` (required), `to`.
 */

/** Pick the input for a bound field from its schema kind, not its name. */
function inputFor(meta: FieldMeta | undefined) {
  if (meta?.kind === "date") return RHFDateInput;
  if (meta?.kind === "number") return RHFNumberInput;
  return RHFTextInput;
}

/** Whole days between two ISO dates, or undefined when either is unusable. */
export function daysBetween(from: unknown, to: unknown): number | undefined {
  if (typeof from !== "string" || typeof to !== "string" || !from || !to) return undefined;
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return undefined;
  return Math.round((b - a) / 86_400_000);
}

export function PeriodField({ control, bind, metas, disabled, descriptor }: CrudMoleculeProps) {
  const t = useT();
  const fromName = bind.from;
  const toName = bind.to;
  const values = useWatch({ control, name: [fromName ?? "", toName ?? ""] }) as unknown[];

  if (!fromName) return null;

  const From = inputFor(metas[fromName]);
  const To = inputFor(toName ? metas[toName] : undefined);
  const days = daysBetween(values?.[0], values?.[1]);
  // Only flag a genuinely inverted range; an unset end is normal (an open contract).
  const inverted = days !== undefined && days < 0;

  return (
    <div>
      <Group align="flex-start" gap="sm" grow wrap="nowrap">
        <From
          control={control}
          name={fromName}
          label={fieldLabel(descriptor, fromName)}
          disabled={disabled}
        />
        {toName && (
          <To
            control={control}
            name={toName}
            label={fieldLabel(descriptor, toName)}
            disabled={disabled}
          />
        )}
      </Group>
      {days !== undefined && (
        <Text size="xs" c={inverted ? "red" : "dimmed"} mt={4}>
          {inverted ? t("inputs.period.inverted") : t("inputs.period.days", { count: days })}
        </Text>
      )}
    </div>
  );
}
