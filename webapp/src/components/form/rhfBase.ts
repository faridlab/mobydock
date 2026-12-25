import { type Control, type FieldValues, type Path, useController } from "react-hook-form";

/** Shared props for every `RHF<Name>` wrapper: the RHF control + field path.
 *  Co-located wrappers (CurrencyInput, NikInput, …) bridge a controlled Mantine
 *  input to react-hook-form with `useRHFField`, same as src/components/form/inputs.tsx. */
export interface RHFBaseProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
}

/**
 * The react-hook-form ↔ controlled-Mantine bridge, defined ONCE so the
 * `useController` boilerplate doesn't get copied into every `RHF<Name>` wrapper.
 * Returns the props each wrapper spreads onto its base input:
 *
 *   export function RHFEmailInput<T extends FieldValues>({ control, name, ...props }) {
 *     return <EmailInput {...props} {...useRHFField(control, name)} />;
 *   }
 *
 * Per-field formatting/parsing lives in the base component's own `onChange`, so
 * this bridge stays a pure passthrough. Spread it AFTER `...props` so the bound
 * value/handlers win.
 */
export function useRHFField<T extends FieldValues>(control: Control<T>, name: Path<T>) {
  const { field, fieldState } = useController({ control, name });
  return {
    value: field.value ?? "",
    onChange: field.onChange,
    onBlur: field.onBlur,
    error: fieldState.error?.message,
  };
}
