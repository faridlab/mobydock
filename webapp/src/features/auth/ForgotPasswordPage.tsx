import { zodResolver } from "@hookform/resolvers/zod";
import { Anchor, Button } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconAlertTriangle, IconCheck } from "@tabler/icons-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { RHFTextInput } from "@/components/form/inputs";
import { StateArt } from "@/components/stateArt";
import { session } from "@/lib/api/adapters";
import { api, getErrorMessage } from "@/lib/api/client";
import { type Translate, useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";
import s from "./AuthCard.module.css";
import { forgotResendSeconds, passwordResetMode, resetCodeLength } from "./forgotPassword";

/** The form's rules, worded in the current language. */
const forgotSchema = (t: Translate) =>
  z.object({
    email: z.string().email(t("auth.invalidEmail")),
  });
type ForgotForm = z.infer<ReturnType<typeof forgotSchema>>;

/** A wait as a clock: 45 → "0:45", 120 → "2:00". */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * Ask for a password reset. In the emailed-code mode (`setPasswordResetMode("code")`, or an adapter that declares
 * `passwordReset: "code"`) the page asks for the code and goes on to the reset page, where the person types it with
 * a new password; the link mode below is the default.
 *
 * Ask for a password-reset link. Where the backend's session adapter sends one (`forgotPassword`), the page asks it
 * and then says where the link went, with a way to ask again once the wait is over; the answer is the same whether
 * or not the address has an account, so the page never says which. A backend without one keeps the plain notice.
 */
export function ForgotPasswordPage() {
  const t = useT();
  const schema = useMemo(() => forgotSchema(t), [t]);
  const { control, handleSubmit, formState } = useForm<ForgotForm>({
    resolver: zodResolver(schema),
    defaultValues: { email: "" },
  });
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [resending, setResending] = useState(false);
  const navigate = useNavigate();
  const byCode = passwordResetMode(session.passwordReset) === "code";

  // Count the wait before "Resend" down to zero, one second at a time.
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1_000);
    return () => clearTimeout(timer);
  }, [wait]);

  const failed = (err: unknown) =>
    notifications.show({
      color: "red",
      title: t("auth.forgot.failed"),
      message: getErrorMessage(err),
    });

  async function send(email: string) {
    await session.forgotPassword?.(api, email);
    setSentTo(email);
    setWait(session.forgotPasswordResendSeconds ?? forgotResendSeconds());
  }

  async function onSubmit(values: ForgotForm) {
    if (!session.forgotPassword) {
      // This backend sends no reset link from here: say only what is true of any address.
      notifications.show({
        color: "teal",
        title: t("auth.forgot.sent"),
        message: t("auth.forgot.sentBody"),
      });
      return;
    }
    try {
      if (byCode) {
        // The code is typed on the reset page, which carries the address on and holds "Send a new code" shut a while.
        await session.forgotPassword(api, values.email);
        await navigate({
          to: "/reset-password",
          search: { email: values.email.trim(), sent: 1 },
        });
        return;
      }
      await send(values.email);
    } catch (err) {
      failed(err);
    }
  }

  async function resend() {
    if (!sentTo || wait > 0) return;
    setResending(true);
    try {
      await send(sentTo);
    } catch (err) {
      failed(err);
    } finally {
      setResending(false);
    }
  }

  const back = (
    <Anchor component={Link} to="/login" fw={600}>
      {t("auth.backToLogin")}
    </Anchor>
  );

  if (sentTo) {
    return (
      <AuthCard
        mark={
          <StateArt
            kind="done"
            place="page"
            fallback={
              <span className={s.done}>
                <IconCheck size={24} aria-hidden />
              </span>
            }
          />
        }
        title={t("auth.forgot.sentTitle")}
        subtitle={t("auth.forgot.sentTo", { email: sentTo })}
        footer={back}
      >
        <div className={s.note}>
          <IconAlertTriangle size={20} aria-hidden style={{ flex: "none" }} />
          <span>{t("auth.forgot.spamTip")}</span>
        </div>
        <Button
          variant="default"
          className={s.waiting}
          fullWidth
          radius="xl"
          h={44}
          disabled={wait > 0}
          loading={resending}
          onClick={() => void resend()}
        >
          {wait > 0 ? t("auth.forgot.resendIn", { time: clock(wait) }) : t("auth.forgot.resend")}
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={t("auth.forgot.title")}
      subtitle={
        byCode
          ? t("auth.forgotCode.subtitle", { length: resetCodeLength() })
          : t("auth.forgot.subtitle")
      }
      footer={back}
    >
      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "contents" }}>
        <RHFTextInput
          control={control}
          name="email"
          label={t("auth.email")}
          placeholder={t("auth.emailPlaceholder")}
          autoComplete="email"
          autoFocus
        />
        <Button type="submit" loading={formState.isSubmitting} fullWidth radius="xl" h={44}>
          {byCode ? t("auth.forgotCode.submit") : t("auth.forgot.submit")}
        </Button>
        {byCode && session.resetPassword ? (
          <Anchor component={Link} to="/reset-password" fz="sm" ta="center">
            {t("auth.forgotCode.haveCode")}
          </Anchor>
        ) : null}
      </form>
    </AuthCard>
  );
}
