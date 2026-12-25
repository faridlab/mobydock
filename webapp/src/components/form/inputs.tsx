import {
  Checkbox,
  type CheckboxProps,
  NumberInput,
  type NumberInputProps,
  PasswordInput,
  type PasswordInputProps,
  Select,
  type SelectProps,
  Switch,
  type SwitchProps,
  Textarea,
  type TextareaProps,
  TextInput,
  type TextInputProps,
} from "@mantine/core";
import { DateInput, type DateInputProps, TimePicker, type TimePickerProps } from "@mantine/dates";
import dayjs from "dayjs";
import { type FieldValues, useController } from "react-hook-form";
import { CurrencyInput, type CurrencyInputProps } from "@/components/form/CurrencyInput";
import { DateTimeInput, type DateTimeInputProps } from "@/components/form/DateTimeInput";
import { type ImageUploadBaseProps, ImageUploadInput } from "@/components/form/ImageUploadInput";
import { parseTypedDate } from "@/lib/dates/parseTypedDate";
import { useLocale } from "@/lib/i18n";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * RHF <-> Mantine wrapper.
 *
 * Mantine inputs are CONTROLLED, so we bridge them with `useRHFField` (the
 * `useController` bridge, defined once in ./rhfBase) — the Controller
 * boilerplate doesn't spread to each field. Wrappers whose value/onChange
 * diverge (Select's `null` default, the boolean Switch/Checkbox, the
 * date string<->ISO bridges) keep `useController` directly.
 *
 * Validation stays in Zod (via zodResolver in useForm). RHF's error.message
 * is mapped straight to Mantine's `error` prop.
 */

export function RHFTextInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<TextInputProps, "value" | "onChange" | "error">) {
  return <TextInput {...props} {...useRHFField(control, name)} />;
}

export function RHFPasswordInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<PasswordInputProps, "value" | "onChange" | "error">) {
  return <PasswordInput {...props} {...useRHFField(control, name)} />;
}

export function RHFNumberInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<NumberInputProps, "value" | "onChange" | "error">) {
  return <NumberInput {...props} {...useRHFField(control, name)} />;
}

export function RHFSelect<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<SelectProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <Select
      {...props}
      // An empty text value is no choice: the select stays blank and offers nothing to clear.
      value={field.value === "" ? null : (field.value ?? null)}
      onChange={field.onChange}
      onBlur={field.onBlur}
      error={fieldState.error?.message}
    />
  );
}

export function RHFSwitch<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<SwitchProps, "checked" | "onChange">) {
  const { field } = useController({ control, name });
  return (
    <Switch
      {...props}
      checked={Boolean(field.value)}
      onChange={(e) => field.onChange(e.currentTarget.checked)}
      onBlur={field.onBlur}
    />
  );
}

export function RHFCheckbox<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<CheckboxProps, "checked" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    <Checkbox
      {...props}
      checked={Boolean(field.value)}
      onChange={(e) => field.onChange(e.currentTarget.checked)}
      onBlur={field.onBlur}
      error={fieldState.error?.message}
    />
  );
}

export function RHFTextarea<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<TextareaProps, "value" | "onChange" | "error">) {
  return <Textarea autosize minRows={2} {...props} {...useRHFField(control, name)} />;
}

/** A stored value shown in the picker, which speaks `YYYY-MM-DD` either way. */
function asDateString(value: unknown): string | null {
  if (!value) return null;
  // Already a date, or an ISO timestamp whose first ten characters are one.
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  return dayjs(value as string).format("YYYY-MM-DD");
}

export function RHFDateInput<T extends FieldValues>({
  control,
  name,
  dateOnly,
  ...props
}: RHFBaseProps<T> &
  Omit<DateInputProps, "value" | "onChange" | "error"> & {
    /**
     * Submit `YYYY-MM-DD` rather than a full timestamp.
     *
     * A `z.string().date()` column rejects a timestamp outright — the form said
     * "Invalid date" about a date the user had just picked correctly. The picker
     * hands back `YYYY-MM-DD` already, so the old conversion through `Date` was
     * not only unnecessary but lossy in the other direction too: west of UTC it
     * shifted the chosen day by one.
     *
     * Off by default, because the same kind covers datetime columns that do want
     * a timestamp. `renderField` sets it from what the schema states.
     */
    dateOnly?: boolean;
  }) {
  const { field, fieldState } = useController({ control, name });
  const locale = useLocale();
  return (
    <DateInput
      clearable
      // Typed text is read in the order the reader's language writes dates (3/2/1990 is 3 February in Indonesian);
      // the picker's own fallback reads it month-first whatever the language.
      dateParser={(text) => parseTypedDate(text, locale)}
      {...props}
      // Mantine v8+ DateInput speaks a date string ('YYYY-MM-DD'), not a Date.
      value={asDateString(field.value)}
      onChange={(value) => {
        if (!value) return field.onChange(null);
        // Kept local: `new Date("2000-02-04")` is UTC midnight, which is the
        // previous day for anyone behind it.
        field.onChange(dateOnly ? value : dayjs(value).toISOString());
      }}
      onBlur={field.onBlur}
      error={fieldState.error?.message}
    />
  );
}

export function RHFCurrencyInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<CurrencyInputProps, "value" | "onChange" | "error">) {
  return <CurrencyInput {...props} {...useRHFField(control, name)} />;
}

export function RHFDateTimeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<DateTimeInputProps, "value" | "onChange" | "error">) {
  const { field, fieldState } = useController({ control, name });
  return (
    // The store-zone picker: shows the store's wall-clock time with its zone label, and hands the form a
    // UTC ISO string (the wire contract, e.g. `estimated_ready_at`), or null when cleared.
    <DateTimeInput
      {...props}
      value={typeof field.value === "string" ? field.value : null}
      onChange={field.onChange}
      onBlur={field.onBlur}
      error={fieldState.error?.message}
    />
  );
}

export function RHFTimeInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<TimePickerProps, "value" | "onChange" | "error">) {
  // Stored verbatim as an 'HH:mm[:ss]' string — no timezone, no date part.
  return <TimePicker {...props} {...useRHFField(control, name)} />;
}

export function RHFImageUploadInput<T extends FieldValues>({
  control,
  name,
  multiple,
  maxFiles,
  ...props
}: RHFBaseProps<T> &
  Omit<ImageUploadBaseProps, "error"> & {
    /** Holds a list of image URLs instead of one. */
    multiple?: boolean;
    maxFiles?: number;
  }) {
  const { field, fieldState } = useController({ control, name });
  const error = fieldState.error?.message;
  return multiple ? (
    <ImageUploadInput
      {...props}
      multiple
      maxFiles={maxFiles}
      value={field.value ?? []}
      onChange={field.onChange}
      error={error}
    />
  ) : (
    <ImageUploadInput {...props} value={field.value} onChange={field.onChange} error={error} />
  );
}
