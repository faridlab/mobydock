import { Box, PasswordInput, type PasswordInputProps, Progress, Stack, Text } from "@mantine/core";
import type { FieldValues } from "react-hook-form";
import { type MessageKey, useT } from "@/lib/i18n";
import { type PasswordStrength, passwordStrength } from "@/lib/validators";
import { type RHFBaseProps, useRHFField } from "./rhfBase";

/**
 * Password field with a strength meter and a requirements checklist on Mantine
 * `PasswordInput` + `Progress` (covers mobile PasswordField / PasswordTextField /
 * PasswordRequirements). Strength logic lives in `@/lib/validators`.
 */
export interface PasswordStrengthInputProps extends PasswordInputProps {
  /** Hide the meter + checklist (plain password field). */
  hideStrength?: boolean;
}

const BAR_COLOR: Record<PasswordStrength["label"], string> = {
  weak: "red",
  fair: "orange",
  good: "yellow",
  strong: "teal",
};

/** The words each strength level shows; the level itself is a value the validator compares. */
const LEVEL: Record<PasswordStrength["label"], MessageKey> = {
  weak: "inputs.password.weak",
  fair: "inputs.password.fair",
  good: "inputs.password.good",
  strong: "inputs.password.strong",
};

const REQS: { key: keyof PasswordStrength["checks"]; label: MessageKey }[] = [
  { key: "length", label: "inputs.password.length" },
  { key: "upper", label: "inputs.password.upper" },
  { key: "lower", label: "inputs.password.lower" },
  { key: "digit", label: "inputs.password.digit" },
  { key: "special", label: "inputs.password.special" },
];

export function PasswordStrengthInput({
  hideStrength,
  value,
  ...props
}: PasswordStrengthInputProps) {
  const t = useT();
  const pw = typeof value === "string" ? value : "";
  const strength = passwordStrength(pw);
  return (
    <Stack gap={6}>
      <PasswordInput value={value} {...props} />
      {!hideStrength && pw.length > 0 && (
        <Box>
          <Progress
            value={(strength.score / 4) * 100}
            color={BAR_COLOR[strength.label]}
            size="sm"
          />
          <Text size="xs" c="dimmed" mt={4} tt="capitalize">
            {t(LEVEL[strength.label])}
          </Text>
          <Stack gap={2} mt={4}>
            {REQS.map((r) => (
              <Text key={r.key} size="xs" c={strength.checks[r.key] ? "teal" : "dimmed"}>
                {strength.checks[r.key] ? "✓" : "○"} {t(r.label)}
              </Text>
            ))}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

export function RHFPasswordStrengthInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<PasswordStrengthInputProps, "value" | "onChange" | "error">) {
  return <PasswordStrengthInput {...props} {...useRHFField(control, name)} />;
}
