import { Group, PinInput, type PinInputProps, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { type FieldValues, useController } from "react-hook-form";
import { useT } from "@/lib/i18n";
import type { RHFBaseProps } from "./rhfBase";

/**
 * One-time-code / PIN entry, built on Mantine `PinInput`. `mask` renders bullets
 * (use for PINs); `length` defaults to 6 (OTP). Emits the concatenated string.
 *
 * Covers the mobile OtpInput / OTPTextField / PINTextField. For the resend
 * countdown, pass `resendSeconds` + `onResend`.
 */
export interface OtpInputProps extends Omit<PinInputProps, "onComplete"> {
  onComplete?: (value: string) => void;
  resendSeconds?: number;
  onResend?: () => void;
}

export function OtpInput({ length = 6, resendSeconds, onResend, ...props }: OtpInputProps) {
  const t = useT();
  const [left, setLeft] = useState(resendSeconds ?? 0);
  useEffect(() => {
    if (!resendSeconds) return;
    setLeft(resendSeconds);
    const id = setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [resendSeconds]);

  return (
    <Group gap="xs">
      <PinInput length={length} type="number" oneTimeCode {...props} />
      {resendSeconds != null &&
        (left > 0 ? (
          <Text size="sm" c="dimmed">
            {t("inputs.otp.resendIn", { count: left })}
          </Text>
        ) : (
          <Text size="sm" c="brand" style={{ cursor: "pointer" }} onClick={onResend}>
            {t("inputs.otp.resend")}
          </Text>
        ))}
    </Group>
  );
}

export function RHFOtpInput<T extends FieldValues>({
  control,
  name,
  ...props
}: RHFBaseProps<T> & Omit<OtpInputProps, "value" | "onChange">) {
  const { field } = useController({ control, name });
  return <OtpInput {...props} value={field.value ?? ""} onChange={field.onChange} />;
}
