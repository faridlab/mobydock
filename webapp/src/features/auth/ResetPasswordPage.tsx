import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Anchor, Button } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { RHFPasswordInput } from "@/components/form/inputs";
import { StateArt } from "@/components/stateArt";
import { session } from "@/lib/api/adapters";
import { api, getErrorMessage } from "@/lib/api/client";
import { type Translate, useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";
import s from "./AuthCard.module.css";
import { passwordResetMode } from "./forgotPassword";
import { ResetPasswordByCode } from "./ResetPasswordByCode";

/** The new password and its repeat; the service checks anything stricter and answers in its own words. */
const resetSchema = (t: Translate) =>
  z
    .object({
      password: z.string().min(8, t("auth.passwordMin", { min: 8 })),
      confirm: z.string().min(1, t("auth.reset.mismatch")),
    })
    .refine((v) => v.password === v.confirm, {
      path: ["confirm"],
      message: t("auth.reset.mismatch"),
    });
type ResetForm = z.infer<ReturnType<typeof resetSchema>>;

/**
 * "Create a new password", opened from the link a forgot-password email carries (`/reset-password?token=…&email=…`).
 * The backend's session adapter sets it (`resetPassword`); once saved the page says so and leads to sign-in, where the
 * new password is used. A link without its token or address, or a backend that resets on a page of its own, says why
 * nothing can be done here and offers a new link.
 */
export function ResetPasswordPage() {
  const search = useSearch({ strict: false }) as { token?: string; email?: string; sent?: 1 };
  // The emailed-code mode asks for the code on this page (`setPasswordResetMode("code")`); a link is the default.
  if (passwordResetMode(session.passwordReset) === "code") {
    return (
      <ResetPasswordByCode email={search.email} token={search.token} sent={search.sent === 1} />
    );
  }
  return <ResetPasswordByLink search={search} />;
}

/** The link mode: the token and the address come in the link, and only the new password is asked. */
function ResetPasswordByLink({ search }: { search: { token?: string; email?: string } }) {
  const t = useT();
  const navigate = useNavigate();
  const schema = useMemo(() => resetSchema(t), [t]);
  const { control, handleSubmit, formState } = useForm<ResetForm>({
    resolver: zodResolver(schema),
    defaultValues: { password: "", confirm: "" },
  });
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const toForgot = (
    <Anchor component={Link} to="/forgot-password" fw={600}>
      {t("auth.reset.requestNew")}
    </Anchor>
  );

  if (!search.token || !search.email || !session.resetPassword) {
    return (
      <AuthCard
        title={t("auth.reset.invalidTitle")}
        subtitle={session.resetPassword ? t("auth.reset.invalidBody") : t("auth.reset.unsupported")}
        footer={toForgot}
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

  const { token, email } = search;
  async function onSubmit(values: ResetForm) {
    setFailed(null);
    try {
      await session.resetPassword?.(api, {
        token,
        email,
        password: values.password,
        passwordConfirmation: values.confirm,
      });
      setDone(true);
    } catch (err) {
      setFailed(getErrorMessage(err));
    }
  }

  return (
    <AuthCard
      title={t("auth.reset.title")}
      subtitle={t("auth.reset.subtitle", { email })}
      footer={
        <Anchor component={Link} to="/login" fw={600}>
          {t("auth.backToLogin")}
        </Anchor>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "contents" }}>
        {failed ? (
          <Alert color="red" title={t("auth.reset.failed")}>
            {failed}
          </Alert>
        ) : null}
        <RHFPasswordInput
          control={control}
          name="password"
          label={t("auth.reset.password")}
          description={t("auth.reset.hint")}
          autoComplete="new-password"
          autoFocus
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
