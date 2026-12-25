import { Group, Select, Text, TextInput } from "@mantine/core";
import { useEffect, useState } from "react";
import { type FieldValues, useController } from "react-hook-form";
import { useT } from "@/lib/i18n";
import { COUNTRY_CODES, splitE164, toE164 } from "@/lib/phone";
import type { RHFBaseProps } from "./rhfBase";

/**
 * A phone number. What the form holds is what was typed, with only the
 * surrounding spaces dropped when the field is left: a phone column is free
 * text up to its length, and an extension ("ext. 45"), a grouping or a leading
 * trunk 0 is part of what someone wrote down. Rewriting it into E.164 lost all
 * of that on every save.
 *
 * `e164` is for a field whose schema says the number is stored as E.164
 * (`statesE164`): it then captures a national number plus a dial code and
 * hands over `+62812…`, defaulting to Indonesia (+62) like the mobile app.
 *
 * Plain controlled component (not RHF-bridged) so it spreads cleanly under
 * @mantine/form: `<PhoneInput value={form.values.phone}
 * onChange={(v) => form.setFieldValue("phone", v)} error={form.errors.phone} />`.
 */
interface PhoneInputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  error?: React.ReactNode;
  /** The field's schema stores E.164: write `+<dial><digits>`. */
  e164?: boolean;
}

// Selected display shows only the dial code; the flag appears in the dropdown
// list via renderOption (keyed by dial).
const DIAL_DATA = COUNTRY_CODES.map((c) => ({ value: c.dial, label: c.dial }));
const FLAG_BY_DIAL = new Map(COUNTRY_CODES.map((c) => [c.dial, c.flag]));

export function PhoneInput(props: PhoneInputProps) {
  return props.e164 ? <E164PhoneInput {...props} /> : <TypedPhoneInput {...props} />;
}

/** A phone kept as typed; only the surrounding spaces go, once the field is left. */
function TypedPhoneInput({
  value,
  onChange,
  onBlur,
  label,
  placeholder = "0812 345 678",
  required,
  disabled,
  error,
}: PhoneInputProps) {
  const held = value ?? "";
  return (
    <TextInput
      label={label}
      withAsterisk={required}
      disabled={disabled}
      error={error}
      placeholder={placeholder}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      value={held}
      onChange={(e) => onChange(e.currentTarget.value)}
      onBlur={() => {
        if (held !== held.trim()) onChange(held.trim());
        onBlur?.();
      }}
    />
  );
}

/** A dial code plus a national number, written as E.164. */
function E164PhoneInput({
  value,
  onChange,
  onBlur,
  label,
  placeholder = "812345678",
  required,
  disabled,
  error,
}: PhoneInputProps) {
  const t = useT();
  const { dial: parsedDial, national } = splitE164(value);

  // Keep the dial in local state so picking a country sticks even when no
  // number has been typed yet (an empty national would otherwise normalize the
  // value back to "" and reset the picker). When the value carries a number,
  // its encoded dial is authoritative (e.g. editing an existing record).
  const [dial, setDial] = useState(parsedDial);
  useEffect(() => {
    if (national) setDial(parsedDial);
  }, [national, parsedDial]);

  const pickDial = (d: string | null) => {
    const nextDial = d ?? dial;
    setDial(nextDial);
    onChange(toE164(nextDial, national));
  };

  return (
    <TextInput
      label={label}
      withAsterisk={required}
      disabled={disabled}
      error={error}
      placeholder={placeholder}
      inputMode="tel"
      value={national}
      onChange={(e) => onChange(toE164(dial, e.currentTarget.value))}
      onBlur={onBlur}
      leftSectionWidth={42}
      leftSectionPointerEvents="all"
      leftSection={
        <Select
          aria-label={t("inputs.phone.countryCode")}
          data={DIAL_DATA}
          value={dial}
          onChange={pickDial}
          disabled={disabled}
          allowDeselect={false}
          comboboxProps={{ width: 120, position: "bottom-start" }}
          renderOption={({ option }) => (
            <Group gap={8} wrap="nowrap">
              <Text component="span">{FLAG_BY_DIAL.get(option.value)}</Text>
              <Text component="span" size="sm">
                {option.value}
              </Text>
            </Group>
          )}
          variant="unstyled"
          w={60}
          styles={{ input: { paddingInline: 4, fontSize: "var(--mantine-font-size-sm)" } }}
        />
      }
    />
  );
}

/** RHF-bridged PhoneInput for the CRUD form engine (see domainFieldInputs). */
export function RHFPhoneInput<T extends FieldValues>({
  control,
  name,
  label,
  disabled,
  e164,
}: RHFBaseProps<T> & { label?: string; disabled?: boolean; e164?: boolean }) {
  const { field, fieldState } = useController({ control, name });
  return (
    <PhoneInput
      value={field.value ?? ""}
      onChange={field.onChange}
      onBlur={field.onBlur}
      label={label}
      disabled={disabled}
      error={fieldState.error?.message}
      e164={e164}
    />
  );
}
