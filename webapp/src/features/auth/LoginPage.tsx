import { zodResolver } from "@hookform/resolvers/zod";
import { Anchor, Button, Checkbox, Group } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Link, type ToOptions, useNavigate, useSearch } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useAuth } from "@/auth/AuthProvider";
import { registrationOpen } from "@/auth/registration";
import { clearSessionEnded, sessionEndedText } from "@/auth/sessionEnded";
import { SESSION_REFUSED } from "@/auth/sessionGate";
import { RHFPasswordInput, RHFTextInput } from "@/components/form/inputs";
import { session } from "@/lib/api/adapters";
import {
  type SignInAnswer,
  type SignInChallenge,
  signInCodesOf,
  type TwoFactorSetup,
} from "@/lib/api/adapters/types";
import { TOO_MANY_REQUESTS, toApiError } from "@/lib/api/client";
import { type Translate, useT } from "@/lib/i18n";
import { AuthCard } from "./AuthCard";
import s from "./AuthCard.module.css";
import { NO_SECOND_FACTOR, SecondFactorField, secondFactorReady } from "./SecondFactorField";
import { RecoveryCodes, ScanStep } from "./TwoFactorSection";

const PASSWORD_MIN = 6;

/** An email address, or with phone sign-in a number of at least eight digits; the form's rules, worded in the current language. */
const loginSchema = (t: Translate, byPhone: boolean) =>
  z.object({
    email: byPhone
      ? z.string().refine(
          (value) => {
            const who = value.trim();
            return who.includes("@")
              ? z.string().email().safeParse(who).success
              : /^\+?[\d\s().-]{8,}$/.test(who) && who.replace(/\D/g, "").length >= 8;
          },
          { message: t("auth.login.invalidIdentifier") },
        )
      : z.string().email(t("auth.invalidEmail")),
    password: z.string().min(PASSWORD_MIN, t("auth.passwordMin", { min: PASSWORD_MIN })),
  });
type LoginForm = { email: string; password: string };

export function LoginPage() {
  const t = useT();
  const byPhone = session.phoneSignIn === true;
  const schema = useMemo(() => loginSchema(t, byPhone), [t, byPhone]);
  const { login, refused } = useAuth();
  const navigate = useNavigate();
  const { redirect } = useSearch({ strict: false }) as { redirect?: string };
  const { control, handleSubmit, formState, setError, clearErrors } = useForm<LoginForm>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });
  // Why the last sign-in did not go through, said over the fields until the next try.
  // A stored session this app refused (`setSessionGate`) is said as soon as the page opens, and so is a session
  // the service ended on its own (`setSessionEndReasons`: an idle limit).
  const [failure, setFailure] = useState<string | null>(() =>
    refused ? t("auth.login.noAccess") : sessionEndedText(),
  );
  // The password was right and the account asks for a code too: the page turns to the code step. The challenge is
  // kept here only, never stored, and dropped with the page.
  const [challenge, setChallenge] = useState<SignInChallenge | null>(null);

  // Return to the page the user was trying to reach, else the dashboard.
  const proceed = () => navigate({ to: (redirect ?? "/") as ToOptions["to"] });

  async function onSubmit(values: LoginForm) {
    setFailure(null);
    clearSessionEnded();
    clearErrors();
    try {
      const pending = await login(values.email, values.password);
      if (pending) {
        setChallenge(pending);
        return;
      }
      proceed();
    } catch (err) {
      const { status, message, code, fieldErrors } = toApiError(err);
      // Signed in, but to an account this app is not for.
      if (code === SESSION_REFUSED) {
        setFailure(t("auth.login.noAccess"));
        return;
      }
      // What the service says about a field of its own (an address it cannot take) is said under that field.
      const fields = (["email", "password"] as const).filter((f) => fieldErrors?.[f]);
      for (const f of fields) setError(f, { message: fieldErrors?.[f] });
      if (fields.length) return;
      // The service refused the pair. It never says which of the two was wrong, so neither does the page: the
      // banner only, no field marked.
      if (status === 400 || status === 401 || status === 403 || status === 422) {
        setFailure(t(byPhone ? "auth.login.wrongIdentifier" : "auth.login.wrong"));
      } else {
        // Anything else (no connection, too many tries, the server failing) in its own words.
        setFailure(message || t("auth.login.failed"));
      }
    }
  }

  if (challenge?.kind === "enrolment") {
    return (
      <EnrolmentStep
        challenge={challenge}
        onDone={proceed}
        onEnded={() => {
          setChallenge(null);
          setFailure(t("auth.twoFactor.expired"));
        }}
        onBack={() => setChallenge(null)}
      />
    );
  }

  if (challenge) {
    return (
      <TwoFactorStep
        challenge={challenge}
        onDone={proceed}
        onEnded={() => {
          // The step can no longer be answered: back to the password, saying why.
          setChallenge(null);
          setFailure(t("auth.twoFactor.expired"));
        }}
        onBack={() => setChallenge(null)}
      />
    );
  }

  return (
    <AuthCard
      title={t("auth.login.title")}
      subtitle={t("auth.login.subtitle")}
      footer={
        registrationOpen() ? (
          <>
            {t("auth.login.noAccount")}{" "}
            <Anchor component={Link} to="/register" fw={600}>
              {t("auth.login.register")}
            </Anchor>
          </>
        ) : null
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} style={{ display: "contents" }}>
        {failure ? (
          <div className={s.note} data-tone="warn" role="alert">
            <IconAlertTriangle size={20} aria-hidden style={{ flex: "none" }} />
            <span>{failure}</span>
          </div>
        ) : null}
        <RHFTextInput
          control={control}
          name="email"
          label={byPhone ? t("auth.login.identifier") : t("auth.email")}
          placeholder={byPhone ? t("auth.login.identifierPlaceholder") : t("auth.emailPlaceholder")}
          autoComplete={byPhone ? "username" : "email"}
          autoFocus
        />
        <RHFPasswordInput
          control={control}
          name="password"
          label={t("auth.password")}
          placeholder={t("auth.passwordPlaceholder")}
          autoComplete="current-password"
        />
        <Group justify="space-between">
          <Checkbox label={t("auth.login.remember")} />
          <Anchor component={Link} to="/forgot-password" size="sm" className={s.link}>
            {t("auth.login.forgot")}
          </Anchor>
        </Group>
        <Button type="submit" loading={formState.isSubmitting} fullWidth radius="xl" h={44}>
          {t("auth.login.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

/**
 * The second step of a sign-in for an account with two-factor on: six digits from the authenticator app (the
 * device may fill them from a message, `one-time-code`), or one of the recovery codes behind a switch. A wrong
 * code says so and clears the boxes; too many wrong codes say how long to wait; a step that has ended sends the
 * person back to the password.
 */
function TwoFactorStep({
  challenge,
  onDone,
  onEnded,
  onBack,
}: {
  challenge: SignInChallenge;
  onDone: () => void;
  onEnded: () => void;
  /** Back to the password, the challenge dropped. */
  onBack: () => void;
}) {
  const t = useT();
  const { completeSignIn } = useAuth();
  const [answer, setAnswer] = useState<SignInAnswer>(NO_SECOND_FACTOR);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const codes = signInCodesOf(session);

  const recovering = "recoveryCode" in answer;

  async function submit(given: SignInAnswer) {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await completeSignIn(challenge, given);
      onDone();
    } catch (err) {
      const { status, code: refusal, message } = toApiError(err);
      if (refusal === codes.expired) {
        onEnded();
        return;
      }
      if (refusal === codes.locked) setFailure(t("auth.twoFactor.locked"));
      else if (status === TOO_MANY_REQUESTS) setFailure(t("auth.twoFactor.tooFast"));
      else if (refusal === codes.invalid || status === 422)
        setFailure(recovering ? t("auth.twoFactor.wrongRecovery") : t("auth.twoFactor.wrong"));
      else setFailure(message || t("auth.login.failed"));
      // The boxes clear for a new try; a recovery code stays as it was typed.
      setAnswer((now) => ("recoveryCode" in now ? now : NO_SECOND_FACTOR));
    } finally {
      setBusy(false);
    }
  }

  const ready = secondFactorReady(answer);

  return (
    <AuthCard
      title={t("auth.twoFactor.title")}
      subtitle={recovering ? t("auth.twoFactor.recoveryPrompt") : t("auth.twoFactor.prompt")}
      footer={
        <Anchor component="button" type="button" onClick={onBack} className={s.link} size="sm">
          {t("auth.backToLogin")}
        </Anchor>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void submit(answer);
        }}
        style={{ display: "contents" }}
        data-two-factor-step
      >
        {failure ? (
          <div className={s.note} data-tone="warn" role="alert">
            <IconAlertTriangle size={20} aria-hidden style={{ flex: "none" }} />
            <span>{failure}</span>
          </div>
        ) : null}
        <SecondFactorField
          value={answer}
          onChange={(next) => {
            // Switching between the app's code and a recovery code starts the step over.
            if ("recoveryCode" in next !== recovering) setFailure(null);
            setAnswer(next);
          }}
          onComplete={(done) => void submit(done)}
          label={false}
          size="lg"
          switchClassName={s.link}
          autoFocus
        />
        <Button type="submit" loading={busy} disabled={!ready} fullWidth radius="xl" h={44}>
          {t("auth.twoFactor.submit")}
        </Button>
      </form>
    </AuthCard>
  );
}

/**
 * A sign-in the service holds until the account switches two-factor on (its role needs it and the grace is over):
 * why, then the switch-on steps of the account page (the QR code or the key by hand, a code from the app), then the
 * recovery codes, shown once. The session begins only once they were put away. The secret and the codes live in
 * this step's state only; a step that has ended sends the person back to the password.
 */
function EnrolmentStep({
  challenge,
  onDone,
  onEnded,
  onBack,
}: {
  challenge: SignInChallenge;
  onDone: () => void;
  onEnded: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const { startSignInEnrolment, confirmSignInEnrolment } = useAuth();
  const codes = signInCodesOf(session);
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<{ recoveryCodes: string[]; enter: () => Promise<void> } | null>(
    null,
  );
  const [entering, setEntering] = useState(false);

  const ended = (err: unknown) => toApiError(err).code === codes.expired;

  async function begin() {
    setFailure(null);
    try {
      setSetup(await startSignInEnrolment(challenge));
    } catch (err) {
      if (ended(err)) onEnded();
      else setFailure(toApiError(err).message || t("auth.login.failed"));
    }
  }

  return (
    <AuthCard
      title={t("auth.twoFactor.enroll.title")}
      subtitle={done ? undefined : t("auth.twoFactor.enroll.atSignIn")}
      footer={
        done ? null : (
          <Anchor component="button" type="button" onClick={onBack} className={s.link} size="sm">
            {t("auth.backToLogin")}
          </Anchor>
        )
      }
    >
      <div data-two-factor-enrollment="sign-in" style={{ display: "contents" }}>
        {failure ? (
          <div className={s.note} data-tone="warn" role="alert">
            <IconAlertTriangle size={20} aria-hidden style={{ flex: "none" }} />
            <span>{failure}</span>
          </div>
        ) : null}
        {done ? (
          <RecoveryCodes
            codes={done.recoveryCodes}
            onDone={async () => {
              if (entering) return;
              setEntering(true);
              try {
                await done.enter();
                onDone();
              } catch (err) {
                setFailure(toApiError(err).message || t("auth.login.failed"));
                setEntering(false);
              }
            }}
          />
        ) : setup ? (
          <ScanStep
            adapter={{
              codes,
              confirm: async (_http, code) => {
                try {
                  const result = await confirmSignInEnrolment(challenge, code);
                  setDone(result);
                  return result.recoveryCodes;
                } catch (err) {
                  if (ended(err)) onEnded();
                  throw err;
                }
              },
            }}
            setup={setup}
            onCancel={onBack}
            onConfirmed={() => undefined}
          />
        ) : (
          <Button onClick={() => void begin()} fullWidth radius="xl" h={44} autoFocus>
            {t("auth.twoFactor.enroll.start")}
          </Button>
        )}
      </div>
    </AuthCard>
  );
}
