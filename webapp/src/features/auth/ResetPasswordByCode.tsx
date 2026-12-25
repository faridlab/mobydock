import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Anchor, Button, PinInput, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck } from "@tabler/icons-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { RHFPasswordInput, RHFTextInput } from "@/components/form/inputs";
import { StateArt } from "@/components/stateArt";
import { session } from "@/lib/api/adapters";
import { api, getErrorMessage } from "@/lib/api/client";
import { type Translate, useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";
import s from "./AuthCard.module.css";
import { forgotResendSeconds, resetCodeDigits, resetCodeLength } from "./forgotPassword";
import { PIN_FITS } from "./pinFit";

/** The address, the mailed code and the new password twice; the service checks anything stricter in its own words. */
const codeResetSchema = (t: Translate, length: number) =>
  z
    .object({
      email: z.string().trim().email(t("auth.invalidEmail")),
      code: z.string().length(length, t("auth.resetCode.codeShort", { length })),
      password: z.string().min(8, t("auth.passwordMin", { min: 8 })),
      confirm: z.string().min(1, t("auth.reset.mismatch")),
    })
    .refine((v) => v.password === v.confirm, {
      path: ["confirm"],
      message: t("auth.reset.mismatch"),
    });
type CodeResetForm = z.infer<ReturnType<typeof codeResetSchema>>;

/** A wait as a clock: 45 → "0:45", 120 → "2:00". */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * "Set a new password" in the emailed-code mode: the person's address (carried from the forgot page, or typed), the
 * code the mail carries (typed, or arriving as `?token=`), and the new password twice, on one page. The adapter's
 * `resetPassword` gets the code as `token`. A new code can be asked for from here once the wait is over; a refusal
 * keeps what was typed and shows the service's words, so a wrong code is fixed without typing the passwords again.
 */
export function ResetPasswordByCode({
  email: carriedEmail,
  token,
  sent,
}: {
  email?: string;
  token?: string;
  /** True when the forgot page has just asked for a code: the page says where it went and holds a new one back. */
  sent: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const length = resetCodeLength();
  const schema = useMemo(() => codeResetSchema(t, length), [t, length]);
  const { control, handleSubmit, formState, getValues, trigger } = useForm<CodeResetForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: carriedEmail ?? "",
      code: resetCodeDigits(token, length),
      password: "",
      confirm: "",
    },
  });
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [wait, setWait] = useState(() =>
    sent ? (session.forgotPasswordResendSeconds ?? forgotResendSeconds()) : 0,
  );
  const [resending, setResending] = useState(false);

  // Count the wait before "Send a new code" down to zero, one second at a time.
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1_000);
    return () => clearTimeout(timer);
  }, [wait]);

  const back = (
    <Anchor component={Link} to="/login" fw={600}>
      {t("auth.backToLogin")}
    </Anchor>
  );

  if (!session.resetPassword) {
    return (
      <AuthCard
        title={t("auth.reset.invalidTitle")}
        subtitle={t("auth.reset.unsupported")}
        footer={back}
      >
        {null}
      </AuthCard>
    );
  }

  if (done) {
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
        title={t("auth.reset.doneTitle")}
        subtitle={t("auth.reset.doneBody")}
      >
        <Button fullWidth radius="xl" h={44} onClick={() => void navigate({ to: "/login" })}>
          {t("auth.reset.toLogin")}
        </Button>
      </AuthCard>
    );
  }

  async function onSubmit(values: CodeResetForm) {
    setFailed(null);
    try {
      await session.resetPassword?.(api, {
        token: values.code,
        email: values.email.trim(),
        password: values.password,
        passwordConfirmation: values.confirm,
      });
      setDone(true);
    } catch (err) {
      setFailed(getErrorMessage(err));
    }
  }

  async function resend() {
    if (wait > 0 || !(await trigger("email"))) return;
    const email = getValues("email").trim();
    setResending(true);
    try {
      await session.forgotPassword?.(api, email);
      setWait(session.forgotPasswordResendSeconds ?? forgotResendSeconds());
      notifications.show({ color: "teal", message: t("auth.resetCode.resent", { email }) });
    } catch (err) {
      setFailed(getErrorMessage(err));
    } finally {
      setResending(false);
    }
  }

  const subtitle =
    sent && carriedEmail
      ? t("auth.resetCode.sentTo", { length, email: carriedEmail })
      : t("auth.resetCode.subtitle", { length });

  return (
    <AuthCard title={t("auth.resetCode.title")} subtitle={subtitle} footer={back}>
      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "contents" }} noValidate>
        {failed ? (
          <Alert color="red" title={t("auth.reset.failed")} role="alert">
            {failed}
          </Alert>
        ) : null}
        <RHFTextInput
          control={control}
          name="email"
          label={t("auth.email")}
          placeholder={t("auth.emailPlaceholder")}
          autoComplete="username"
          autoFocus={!carriedEmail}
        />
        <Controller
          control={control}
          name="code"
          render={({ field, fieldState }) => (
            <Stack gap={6}>
              <Text size="sm" fw={500}>
                {t("auth.resetCode.code")}
              </Text>
              <PinInput
                length={length}
                type="number"
                oneTimeCode
                placeholder=""
                styles={PIN_FITS}
                value={field.value}
                onChange={(v) => field.onChange(resetCodeDigits(v, length))}
                onBlur={field.onBlur}
                autoFocus={Boolean(carriedEmail) && !field.value}
                error={Boolean(fieldState.error)}
                getInputProps={(i) => ({ "aria-label": t("auth.verify.digit", { n: i + 1 }) })}
              />
              {fieldState.error ? (
                <Text size="xs" c="var(--bb-bad)" role="alert">
                  {fieldState.error.message}
                </Text>
              ) : null}
            </Stack>
          )}
        />
        <Button
          type="button"
          variant="subtle"
          size="compact-sm"
          className={s.waiting}
          style={{ alignSelf: "flex-start" }}
          disabled={wait > 0}
          loading={resending}
          onClick={() => void resend()}
        >
          {wait > 0
            ? t("auth.resetCode.resendIn", { time: clock(wait) })
            : t("auth.resetCode.resend")}
        </Button>
        <RHFPasswordInput
          control={control}
          name="password"
          label={t("auth.reset.password")}
          description={t("auth.reset.hint")}
          autoComplete="new-password"
        />
        <RHFPasswordInput
          control={control}
          name="confirm"
          label={t("auth.reset.confirm")}
          autoComplete="new-password"
        />
        <Button type="submit" loading={formState.isSubmitting} fullWidth radius="xl" h={44}>
          {t("auth.reset.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}
