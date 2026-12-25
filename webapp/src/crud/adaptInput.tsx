import type { ComponentType } from "react";
import { RHFPhoneInput } from "@/components/form/PhoneInput";
import { statesE164 } from "@/lib/phone";
import type { CrudFieldInputProps } from "./types";

/**
 * Shared adapter from a generic `RHF*` wrapper (control/name/label/disabled) to the
 * `CrudFieldInputProps` the engine passes. Used by BOTH the field-name regex table
 * (`domainFieldInputs`) and the string-token registry (`inputTokens`) so the
 * prop-forwarding contract lives in one place and can't drift between the two.
 */
type AnyRHFInput = ComponentType<{
  control: CrudFieldInputProps["control"];
  name: string;
  label?: string;
  disabled?: boolean;
}>;

export const adapt = (Input: AnyRHFInput) => (p: CrudFieldInputProps) => (
  <Input control={p.control} name={p.name} label={p.label} disabled={p.disabled} />
);

/**
 * A phone field, kept as typed unless its schema says the number is stored as
 * E.164. Shared by the name rules and the `phone` token for the same reason as
 * `adapt`: one reading of the schema, whichever way the input was chosen.
 */
export const PhoneFieldInput = (p: CrudFieldInputProps) => (
  <RHFPhoneInput
    control={p.control}
    name={p.name}
    label={p.label}
    disabled={p.disabled}
    e164={statesE164(p.meta?.description)}
  />
);

// The image-field rule lives in a React-free module so the editing policy can read it too.
export { IMAGE_FIELD_RE, isImageField } from "./imageFields";
