import { zodResolver } from "@hookform/resolvers/zod";
import { Anchor, Button } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { getTermsUrl } from "@/auth/registration";
import { RHFCheckbox, RHFPasswordInput, RHFTextInput } from "@/components/form/inputs";
import { type ApiError, api, toApiError } from "@/lib/api/client";
import { type Translate, useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";

const PASSWORD_MIN = 6;

/** The form's rules, worded in the current language. */
const registerSchema = (t: Translate) =>
  z.object({
    name: z.string().trim().min(1, t("auth.nameRequired")),
    email: z.string().email(t("auth.invalidEmail")),
    password: z.string().min(PASSWORD_MIN, t("auth.passwordMin", { min: PASSWORD_MIN })),
    acceptTerms: z
      .boolean()
      .refine((v) => v === true, { message: t("auth.register.termsRequired") }),
  });
type RegisterForm = z.infer<ReturnType<typeof registerSchema>>;

/** Backend wraps the register result and always replies 200 — success lives in the body. */
interface RegisterResponse {
  success: boolean;
  data?: { success: boolean; message: string; errors: string[] };
  error?: { message?: string };
}

export function RegisterPage() {
  const t = useT();
  const schema = useMemo(() => registerSchema(t), [t]);
  const navigate = useNavigate();
  const { control, handleSubmit, formState } = useForm<RegisterForm>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", email: "", password: "", acceptTerms: false },
  });

  async function onSubmit(values: RegisterForm) {
    // The form collects one "Name"; the backend wants first/last separately.
    const parts = values.name.trim().split(/\s+/);
    const firstName = parts[0];
    const lastName = parts.slice(1).join(" ");

    try {
      const res = await api
        .post("api/v1/auth/register", {
          json: {
            email: values.email,
            password: values.password,
            // No separate confirm field in this flow — Zod already validated the password.
            confirm_password: values.password,
            first_name: firstName,
            last_name: lastName,
            accept_terms: values.acceptTerms,
          },
        })
        .json<RegisterResponse>();

      if (res.success && res.data?.success) {
        // The backend emails a 6-digit code — carry the email to the OTP screen.
        notifications.show({
          color: "teal",
          title: t("auth.register.created"),
          message: t("auth.register.codeSent"),
        });
        navigate({ to: "/verify-email", search: { email: values.email } });
        return;
      }

      notifications.show({
        color: "red",
        title: t("auth.register.failed"),
        message:
          res.data?.errors?.[0] ?? res.data?.message ?? res.error?.message ?? t("auth.tryAgain"),
      });
    } catch (err) {
      notifications.show({
        color: "red",
        title: t("auth.register.failed"),
        message: toApiError(err as ApiError).message,
      });
    }
  }

  const terms = getTermsUrl();
  return (
    <AuthCard
      title={t("auth.register.title")}
      subtitle={t("auth.register.subtitle")}
      footer={
        <>
          {t("auth.register.haveAccount")}{" "}
          <Anchor component={Link} to="/login" fw={600}>
            {t("auth.register.login")}
          </Anchor>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "contents" }}>
        <RHFTextInput
          control={control}
          name="name"
          label={t("auth.name")}
          placeholder={t("auth.namePlaceholder")}
          autoComplete="name"
          autoFocus
        />
        <RHFTextInput
          control={control}
          name="email"
          label={t("auth.email")}
          placeholder={t("auth.emailPlaceholder")}
          autoComplete="email"
        />
        <RHFPasswordInput
          control={control}
          name="password"
          label={t("auth.password")}
          placeholder={t("auth.passwordPlaceholder")}
          autoComplete="new-password"
        />
        <RHFCheckbox
          control={control}
          name="acceptTerms"
          label={
            terms ? (
              <>
                {t("auth.register.acceptBefore")}{" "}
                <Anchor href={terms} target="_blank" rel="noopener noreferrer" inherit>
                  {t("auth.register.termsWord")}
                </Anchor>
              </>
            ) : (
              t("auth.register.acceptTerms")
            )
          }
        />
        <Button type="submit" loading={formState.isSubmitting} fullWidth radius="xl" h={44}>
          {t("auth.register.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}
