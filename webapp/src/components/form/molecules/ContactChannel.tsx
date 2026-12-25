import { Group } from "@mantine/core";
import { fieldLabel } from "@/crud/fieldLabels";
import type { CrudMoleculeProps } from "@/crud/types";
import { RHFEmailInput } from "../EmailInput";
import { RHFPhoneInput } from "../PhoneInput";

/**
 * How to reach someone: email, mobile, landline.
 *
 * Eight entities group these — `Employee`, `EmployeeContact`, `Company`, `Branch`,
 * `PartyContact`, `PartyEmail`, `PartyPhone`, `Candidate`. Four others hold an email
 * as a token target (`User`, `PasswordReset`, `EmailVerificationToken`,
 * `MailBlacklist`); an address you send a reset link to is not a contact block, so
 * they are deliberately excluded.
 *
 * Renders only bound slots, so `PartyEmail` (email only) and `PartyPhone` (phone only)
 * use the same component as `Employee` (all three).
 *
 * Slots: `email`, `mobile`, `phone`.
 */
export function ContactChannel({ control, bind, disabled, descriptor }: CrudMoleculeProps) {
  const slots = [
    { name: bind.email, Input: RHFEmailInput },
    { name: bind.mobile, Input: RHFPhoneInput },
    { name: bind.phone, Input: RHFPhoneInput },
  ].filter((s): s is { name: string; Input: typeof RHFEmailInput } => Boolean(s.name));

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
