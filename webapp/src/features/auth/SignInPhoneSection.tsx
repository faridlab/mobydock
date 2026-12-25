import { Button, Group, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { SettingsSection } from "@/components/save/SettingsPage";
import { session } from "@/lib/api/adapters";
import {
  type SignInAnswer,
  type SignInPhone,
  type SignInPhoneAdapter,
  twoFactorCodesOf,
} from "@/lib/api/adapters/types";
import { api, TOO_MANY_REQUESTS, toApiError } from "@/lib/api/client";
import { useT } from "@/lib/i18n";
import { NO_SECOND_FACTOR, SecondFactorField, secondFactorReady } from "./SecondFactorField";
import { useTwoFactorEnabled } from "./useTwoFactorEnabled";

/** What the section shows: the number, or the step that writes or removes one. */
type Step = "idle" | "change" | "remove";

/**
 * The phone number the person signs in with, on their account page: what it is, and the way to change or remove it
 * with the current password (and a code when two-factor sign-in is on). Draws nothing for an account that has no
 * number and may not set one, or where the backend keeps none.
 */
export function SignInPhoneSection() {
  const t = useT();
  const adapter = session.signInPhone;
  const [current, setCurrent] = useState<SignInPhone | null>(null);
  const [failed, setFailed] = useState(false);
  const [step, setStep] = useState<Step>("idle");

  const load = useCallback(async () => {
    const phones = session.signInPhone;
    if (!phones) return;
    setFailed(false);
    try {
      setCurrent(await phones.read(api));
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!adapter) return null;
  if (!failed && (!current || (!current.canChange && !current.phone))) return null;

  return (
    <SettingsSection
      id="sign-in-phone"
      title={t("auth.phone.title")}
      description={t("auth.phone.hint")}
    >
      {failed || !current ? (
        <Stack gap="sm" align="flex-start">
          <Text size="sm" c="dimmed">
            {t("auth.phone.loadFailed")}
          </Text>
          <Button variant="default" size="compact-sm" onClick={() => void load()}>
            {t("auth.tryAgain")}
          </Button>
        </Stack>
      ) : step === "idle" ? (
        <Stack gap="sm" align="flex-start" data-sign-in-phone={current.phone ? "set" : "none"}>
          <Text size="sm" fw={500}>
            {current.phone ?? t("auth.phone.none")}
          </Text>
          <Group gap={8}>
            {current.canChange ? (
              <Button variant="default" onClick={() => setStep("change")}>
                {t(current.phone ? "auth.phone.change" : "auth.phone.add")}
              </Button>
            ) : null}
            {current.phone ? (
              <Button variant="default" onClick={() => setStep("remove")}>
                {t("auth.phone.remove")}
              </Button>
            ) : null}
          </Group>
        </Stack>
      ) : (
        <PhoneForm
          adapter={adapter}
          removing={step === "remove"}
          onCancel={() => setStep("idle")}
          onDone={(next) => {
            setCurrent(next);
            setStep("idle");
          }}
        />
      )}
    </SettingsSection>
  );
}

function PhoneForm({
  adapter,
  removing,
  onCancel,
  onDone,
}: {
  adapter: SignInPhoneAdapter;
  removing: boolean;
  onCancel: () => void;
  onDone: (next: SignInPhone) => void;
}) {
  const t = useT();
  const twoFactor = useTwoFactorEnabled();
  // A service that asks for a code the page did not know to ask for (its two-factor state unread) makes it show.
  const [codeAsked, setCodeAsked] = useState(false);
  const needsCode = twoFactor === true || codeAsked;
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [answer, setAnswer] = useState<SignInAnswer>(NO_SECOND_FACTOR);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{
    phone?: string;
    password?: string;
    code?: string;
    other?: string;
  }>({});
  const ready =
    (removing || phone.trim().length > 0) &&
    password.length > 0 &&
    (!needsCode || secondFactorReady(answer));

  /** Each refusal under the field it is about. */
  function refused(err: unknown) {
    const { status, code, message, fieldErrors } = toApiError(err);
    const codes = twoFactorCodesOf(session.twoFactor);
    if (code === codes.locked) return { code: t("auth.twoFactor.locked") };
    if (status === TOO_MANY_REQUESTS) return { other: t("auth.twoFactor.tooFast") };
    if (code === codes.invalid) return { code: t("auth.twoFactor.wrong") };
    if (fieldErrors?.current_password) return { password: t("auth.twoFactor.wrongPassword") };
    if (fieldErrors?.code || fieldErrors?.recovery_code) {
      setCodeAsked(true);
      return { code: fieldErrors.code ?? fieldErrors.recovery_code };
    }
    if (code === "phone_invalid" || code === "phone_unavailable") return { phone: message };
    return { other: message || t("auth.phone.failed") };
  }

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        setErrors({});
        try {
          onDone(
            await adapter.change(api, {
              phone: removing ? null : phone.trim(),
              password,
              ...(needsCode ? { answer } : {}),
            }),
          );
        } catch (err) {
          setErrors(refused(err));
          // A code from the app is used up or wrong either way; a recovery code stays as typed.
          setAnswer((now) => ("recoveryCode" in now ? now : NO_SECOND_FACTOR));
          setBusy(false);
        }
      }}
    >
      <Stack gap="md" data-sign-in-phone-step={removing ? "remove" : "change"}>
        {removing ? <Text size="sm">{t("auth.phone.removeHint")}</Text> : null}
        {errors.other ? (
          <Text size="sm" c="var(--bb-bad)" role="alert">
            {errors.other}
          </Text>
        ) : null}
        {removing ? null : (
          <TextInput
            label={t("auth.phone.new")}
            type="tel"
            autoComplete="tel"
            maxLength={32}
            value={phone}
            onChange={(e) => setPhone(e.currentTarget.value)}
            error={errors.phone}
            autoFocus
          />
        )}
        <PasswordInput
          label={t("auth.twoFactor.section.password")}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          error={errors.password}
        />
        {needsCode ? (
          <SecondFactorField
            value={answer}
            onChange={(next) => {
              setErrors({});
              setAnswer(next);
            }}
            error={errors.code}
          />
        ) : null}
        <Group gap={8}>
          <Button type="submit" loading={busy} disabled={!ready}>
            {t(removing ? "auth.phone.removeConfirm" : "auth.phone.save")}
          </Button>
          <Button variant="default" onClick={onCancel} disabled={busy}>
            {t("auth.twoFactor.section.cancel")}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
