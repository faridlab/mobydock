import { Anchor, Button, Group, PinInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type ApiError, api, toApiError } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";

const OTP_LENGTH = 6;

/** Both endpoints wrap their result and reply 200 — success lives in the body. */
interface VerifyResponse {
  success: boolean;
  data?: { success: boolean; email_verified: boolean; message: string };
  error?: { message?: string };
}
interface ResendResponse {
  success: boolean;
  data?: { cooldown_minutes?: number };
}

/**
 * OTP verification after registration: the backend emails a 6-digit code, which
 * is exchanged here for an active account (`POST /auth/verify-email`). No tokens
 * are issued, so a verified user is sent to /login to sign in.
 */
export function VerifyEmailPage() {
  const tr = useT();
  const navigate = useNavigate();
  const { email } = useSearch({ strict: false }) as { email?: string };
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Count the resend cooldown down to zero, one second at a time.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function onVerify() {
    if (otp.length !== OTP_LENGTH || !email) return;
    setSubmitting(true);
    try {
      const res = await api
        .post("api/v1/auth/verify-email", {
          json: { email, verification_token: otp },
        })
        .json<VerifyResponse>();

      if (res.success && res.data?.success) {
        notifications.show({
          color: "teal",
          title: tr("auth.verify.verified"),
          message: tr("auth.verify.active"),
        });
        navigate({ to: "/login" });
        return;
      }

      notifications.show({
        color: "red",
        title: tr("auth.verify.failed"),
        message: res.data?.message ?? res.error?.message ?? tr("auth.verify.badCode"),
      });
      setOtp("");
    } catch (err) {
      notifications.show({
        color: "red",
        title: tr("auth.verify.failed"),
        message: toApiError(err as ApiError).message,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function onResend() {
    if (!email || cooldown > 0) return;
    try {
      const res = await api
        .post("api/v1/auth/resend-verification", { json: { email } })
        .json<ResendResponse>();
      // Backend enforces a cooldown; mirror it in the UI so the button stays disabled.
      setCooldown((res.data?.cooldown_minutes ?? 2) * 60);
      notifications.show({
        color: "teal",
        title: tr("auth.verify.codeSent"),
        message: tr("auth.verify.codeOnItsWay"),
      });
    } catch (err) {
      notifications.show({
        color: "red",
        title: tr("auth.verify.resendFailed"),
        message: toApiError(err as ApiError).message,
      });
    }
  }

  return (
    <AuthCard
      title={tr("auth.verify.title")}
      subtitle={email ? tr("auth.verify.promptTo", { email }) : tr("auth.verify.prompt")}
      footer={
        <Anchor component={Link} to="/login" fw={600}>
          {tr("auth.backToLogin")}
        </Anchor>
      }
    >
      <PinInput
        length={OTP_LENGTH}
        type="number"
        oneTimeCode
        // The first box takes the code at once; a code pasted into it fills all six.
        autoFocus
        // Empty boxes, not the "○" Mantine draws by default, which reads as a row of radio buttons.
        placeholder=""
        size="lg"
        value={otp}
        onChange={setOtp}
        onComplete={onVerify}
        getInputProps={(i) => ({ "aria-label": tr("auth.verify.digit", { n: i + 1 }) })}
        // Span the full card width so the boxes line up with the button's edges and sit at even intervals;
        // center the digit inside each square (Mantine left-aligns the input text by default).
        styles={{
          root: { display: "flex", width: "100%", justifyContent: "space-between" },
          input: { textAlign: "center", paddingInline: 0 },
        }}
      />
      <Button
        onClick={onVerify}
        loading={submitting}
        disabled={otp.length !== OTP_LENGTH || !email}
        fullWidth
        radius="xl"
        h={44}
      >
        {tr("auth.verify.submit")}
      </Button>
      <Group justify="center">
        <Anchor
          component="button"
          type="button"
          size="sm"
          onClick={onResend}
          c={cooldown > 0 || !email ? "dimmed" : undefined}
          style={cooldown > 0 || !email ? { pointerEvents: "none" } : undefined}
        >
          {cooldown > 0
            ? tr("auth.verify.resendIn", { seconds: cooldown })
            : tr("auth.verify.resend")}
        </Anchor>
      </Group>
    </AuthCard>
  );
}
