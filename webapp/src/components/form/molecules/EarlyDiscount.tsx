import { SimpleGrid } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import { renderField } from "@/crud/fieldRegistry";
import type { CrudMoleculeProps } from "@/crud/types";
import { RHFPercentageInput } from "../PercentageInput";

/**
 * Pay early, pay less — the discount percentage, its deadline, and the account the
 * discount posts to.
 *
 * Four entities: `PaymentTerm` defines it as a RULE (`discount_days`, relative), while
 * `SalesInvoice` and `PurchaseInvoice` carry the RESOLVED
 * `early_pay_discount_deadline` (absolute) and `PaymentAllocation` records the amount
 * actually taken. Same block, one relative and one absolute — which is why the
 * deadline slot accepts either and renders by schema kind.
 *
 * Slots: `percent` (required), `deadline` or `days`, `account`, `tax_basis`, `enabled`.
 */
export function EarlyDiscount({ control, bind, metas, disabled, descriptor }: CrudMoleculeProps) {
  const percentName = bind.percent;
  if (!percentName) return null;
  const rest = ["enabled", "days", "deadline", "account", "tax_basis"]
    .map((slot) => bind[slot])
    .filter((n): n is string => Boolean(n) && Boolean(metas[n]));

  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
      <RHFPercentageInput
        control={control}
        name={percentName}
        label={fieldLabel(descriptor, percentName)}
        disabled={disabled}
      />
      {rest.map((name) => (
        <div key={name}>
          {renderField({
            control,
            name,
            label: fieldLabel(descriptor, name),
            meta: metas[name],
            disabled,
          })}
        </div>
      ))}
    </SimpleGrid>
  );
}
