import { Group } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import { renderField } from "@/crud/fieldRegistry";
import { relationTargetOf } from "@/crud/relations";
import type { CrudMoleculeProps } from "@/crud/types";
import { RHFBankAccountInput } from "../BankAccountInput";
import { RHFTextInput } from "../inputs";

/**
 * A bank, an account number, and the name on the account.
 *
 * `EmployeeBankAccount` (payroll disbursement) and `BankAccount` (the company's own
 * accounts). The `bank` slot resolves to a DIFFERENT entity in each —
 * `backbone_employee.Bank` or `backbone_banking.Bank` — which is finding F5, and the
 * reason the target is resolved from the descriptor rather than assumed.
 *
 * Slots: `bank`, `account_number` (required), `account_name`.
 */
export function BankAccountField({
  control,
  bind,
  metas,
  descriptor,
  disabled,
}: CrudMoleculeProps) {
  const numberName = bind.account_number;
  if (!numberName) return null;
  const bankName = bind.bank;
  const bankMeta = bankName ? metas[bankName] : undefined;

  return (
    <Group align="flex-start" gap="sm" grow wrap="nowrap">
      {bankName && bankMeta && (
        <div>
          {renderField({
            control,
            name: bankName,
            label: fieldLabel(descriptor, bankName),
            meta: bankMeta,
            disabled,
            relation: {
              resource: relationTargetOf(descriptor, bankName) ?? "",
              labelField: "name",
            },
          })}
        </div>
      )}
      <RHFBankAccountInput
        control={control}
        name={numberName}
        label={fieldLabel(descriptor, numberName)}
        disabled={disabled}
      />
      {bind.account_name && (
        <RHFTextInput
          control={control}
          name={bind.account_name}
          label={fieldLabel(descriptor, bind.account_name)}
          disabled={disabled}
        />
      )}
    </Group>
  );
}
