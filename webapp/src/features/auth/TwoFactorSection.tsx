import {
  Box,
  Button,
  Code,
  CopyButton,
  Group,
  PasswordInput,
  PinInput,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import { IconCheck, IconCopy, IconDownload } from "@tabler/icons-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { StatusPill } from "@/components/primitives";
import { SettingsSection } from "@/components/save/SettingsPage";
import { session } from "@/lib/api/adapters";
import {
  type SignInAnswer,
  type TwoFactorAdapter,
  type TwoFactorSetup,
  type TwoFactorStatus,
  twoFactorCodesOf,
} from "@/lib/api/adapters/types";
import { api, TOO_MANY_REQUESTS, toApiError } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { PIN_FITS } from "./pinFit";
import { NO_SECOND_FACTOR, SecondFactorField, secondFactorReady } from "./SecondFactorField";

const CODE_LENGTH = 6;

/**
 * What the panel shows: the state, or one of the steps of a change. The secret and the recovery codes live only in
 * this state, for as long as their step is on screen: they are never logged, cached or stored, and leaving the step
 * (or the page) drops them.
 */
type Step =
  | { name: "idle" }
  | { name: "password" }
  | { name: "scan"; setup: TwoFactorSetup }
  | { name: "codes"; codes: string[] }
  | { name: "disable" }
  | { name: "renew" };

/**
 * Two-factor sign-in on the account page: whether it is on, and the way to switch it on (the current password,
 * then the QR code or the key typed by hand into an authenticator app, then a code from the app to confirm), to
 * see the recovery codes once (with copy and download), to switch it off (password and a code) and to renew the
 * recovery codes. Draws nothing when the backend offers no two-factor sign-in.
 */
export function TwoFactorSection({
  allowDisable = true,
  disableNote,
  onEnabled,
}: {
  /** `false` leaves out the way to switch it off, for a product whose people are not allowed to turn it off. */
  allowDisable?: boolean;
  /** Said in place of the switch-off button when `allowDisable` is false: why, and who to ask. */
  disableNote?: ReactNode;
  /** Called once two-factor is on and the recovery codes were put away. */
  onEnabled?: () => void;
}) {
  const t = useT();
  if (!session.twoFactor) return null;
  return (
    <SettingsSection
      id="two-factor"
      title={t("auth.twoFactor.section.title")}
      description={t("auth.twoFactor.section.hint")}
    >
      <TwoFactorPanel allowDisable={allowDisable} disableNote={disableNote} onEnabled={onEnabled} />
    </SettingsSection>
  );
}

/** The section's content on its own, for a screen that is not a settings page (the enrolment screen). */
export function TwoFactorPanel({
  adapter = session.twoFactor,
  onEnabled,
  allowDisable = true,
  disableNote,
}: {
  adapter?: TwoFactorAdapter;
  /** Called once two-factor is on and the recovery codes were put away. */
  onEnabled?: () => void;
  /** `false` leaves out the way to switch it off. */
  allowDisable?: boolean;
  /** Said in place of the switch-off button when `allowDisable` is false. */
  disableNote?: ReactNode;
}) {
  const t = useT();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ name: "idle" });

  const load = useCallback(async () => {
    if (!adapter) return;
    setLoadError(null);
    try {
      setStatus(await adapter.status(api));
    } catch (err) {
      setLoadError(toApiError(err).message || t("auth.twoFactor.section.loadFailed"));
    }
  }, [adapter, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!adapter) return null;
  if (loadError) {
    return (
      <Stack gap="sm" align="flex-start">
        <Text size="sm" c="dimmed">
          {loadError}
        </Text>
        <Button variant="default" size="compact-sm" onClick={() => void load()}>
          {t("auth.tryAgain")}
        </Button>
      </Stack>
    );
  }
  if (!status) {
    return (
      <Text size="sm" c="dimmed" role="status">
        {t("common.loading")}
      </Text>
    );
  }

  const back = () => setStep({ name: "idle" });

  switch (step.name) {
    case "password":
      return (
        <PasswordStep
          adapter={adapter}
          onCancel={back}
          onReady={(setup) => setStep({ name: "scan", setup })}
        />
      );
    case "scan":
      return (
        <ScanStep
          adapter={adapter}
          setup={step.setup}
          onCancel={back}
          onConfirmed={(codes) => setStep({ name: "codes", codes })}
        />
      );
    case "codes":
      return (
        <RecoveryCodes
          codes={step.codes}
          onDone={() => {
            setStep({ name: "idle" });
            void load();
            onEnabled?.();
          }}
        />
      );
    case "disable":
      return (
        <ChangeStep
          adapter={adapter}
          kind="disable"
          onCancel={back}
          onDone={() => {
            setStep({ name: "idle" });
            void load();
          }}
        />
      );
    case "renew":
      return (
        <ChangeStep
          adapter={adapter}
          kind="renew"
          onCancel={back}
          onDone={(codes) => setStep(codes ? { name: "codes", codes } : { name: "idle" })}
        />
      );
    default:
      return status.enabled ? (
        <Stack gap="sm" align="flex-start" data-two-factor="on">
          <StatusPill status="on" tone="good" label={t("auth.twoFactor.section.on")} />
          <Text size="sm" c="dimmed">
            {status.confirmedAt
              ? t("auth.twoFactor.section.onSince", { date: formatDateTime(status.confirmedAt) })
              : t("auth.twoFactor.section.onHint")}{" "}
            {t("auth.twoFactor.section.codesLeft", { count: status.recoveryCodesLeft })}
          </Text>
          <Group gap={8}>
            <Button variant="default" onClick={() => setStep({ name: "renew" })}>
              {t("auth.twoFactor.section.renew")}
            </Button>
            {allowDisable ? (
              <Button variant="default" onClick={() => setStep({ name: "disable" })}>
                {t("auth.twoFactor.section.disable")}
              </Button>
            ) : null}
          </Group>
          {!allowDisable && disableNote ? (
            <Text size="sm" c="dimmed" data-two-factor-locked>
              {disableNote}
            </Text>
          ) : null}
        </Stack>
      ) : (
        <Stack gap="sm" align="flex-start" data-two-factor="off">
          <StatusPill status="off" tone="neutral" label={t("auth.twoFactor.section.off")} />
          <Text size="sm" c="dimmed">
            {t("auth.twoFactor.section.offHint")}
          </Text>
          <Button onClick={() => setStep({ name: "password" })}>
            {t("auth.twoFactor.section.enable")}
          </Button>
        </Stack>
      );
  }
}

/** A refusal in the words of the step: a wrong code, too many of them, a wrong password, or the service's own. */
function useRefusal(adapter: Pick<TwoFactorAdapter, "codes">) {
  const t = useT();
  const codes = twoFactorCodesOf(adapter);
  return (err: unknown): { field?: "password" | "code"; message: string } => {
    const { status, code, message, fieldErrors } = toApiError(err);
    if (code === codes.locked) return { field: "code", message: t("auth.twoFactor.locked") };
    if (status === TOO_MANY_REQUESTS) return { message: t("auth.twoFactor.tooFast") };
    if (code === codes.invalid) return { field: "code", message: t("auth.twoFactor.wrong") };
    const passwordError = fieldErrors?.current_password ?? fieldErrors?.password;
    if (passwordError) return { field: "password", message: t("auth.twoFactor.wrongPassword") };
    const codeError = fieldErrors?.code ?? fieldErrors?.recovery_code;
    if (codeError) return { field: "code", message: codeError };
    return { message: message || t("auth.twoFactor.section.failed") };
  };
}

function Actions({ children }: { children: ReactNode }) {
  return <Group gap={8}>{children}</Group>;
}

/**
 * Switching on starts with the current password; where the backend asks for none (`passwordFree`), the new secret is
 * asked for straight away instead.
 */
function PasswordStep(props: {
  adapter: TwoFactorAdapter;
  onCancel: () => void;
  onReady: (setup: TwoFactorSetup) => void;
}) {
  return props.adapter.passwordFree ? <StartStep {...props} /> : <PasswordForm {...props} />;
}

/** Switching on where no password is asked: the secret is fetched at once, with a retry when that fails. */
function StartStep({
  adapter,
  onCancel,
  onReady,
}: {
  adapter: TwoFactorAdapter;
  onCancel: () => void;
  onReady: (setup: TwoFactorSetup) => void;
}) {
  const t = useT();
  const refusal = useRefusal(adapter);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is the retry trigger; the callbacks are the parent's.
  useEffect(() => {
    let live = true;
    setError(null);
    adapter
      .enable(api, "")
      .then((setup) => live && onReady(setup))
      .catch((err: unknown) => live && setError(refusal(err).message));
    return () => {
      live = false;
    };
  }, [attempt]);
  return (
    <Stack gap="md" align="flex-start" data-two-factor-step="start">
      {error ? (
        <Text size="sm" c="var(--bb-bad)" role="alert">
          {error}
        </Text>
      ) : (
        <Text size="sm" c="dimmed" role="status">
          {t("common.loading")}
        </Text>
      )}
      <Actions>
        {error ? (
          <Button onClick={() => setAttempt((n) => n + 1)}>{t("auth.tryAgain")}</Button>
        ) : null}
        <Button variant="default" onClick={onCancel}>
          {t("auth.twoFactor.section.cancel")}
        </Button>
      </Actions>
    </Stack>
  );
}

/** The current password, then the new secret. */
function PasswordForm({
  adapter,
  onCancel,
  onReady,
}: {
  adapter: TwoFactorAdapter;
  onCancel: () => void;
  onReady: (setup: TwoFactorSetup) => void;
}) {
  const t = useT();
  const refusal = useRefusal(adapter);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!password) return;
        setBusy(true);
        setError(null);
        try {
          onReady(await adapter.enable(api, password));
        } catch (err) {
          setError(refusal(err).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Stack gap="md" data-two-factor-step="password">
        <Text size="sm">{t("auth.twoFactor.section.passwordFirst")}</Text>
        <PasswordInput
          label={t("auth.twoFactor.section.password")}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          error={error}
          autoFocus
        />
        <Actions>
          <Button type="submit" loading={busy} disabled={!password}>
            {t("auth.twoFactor.section.continue")}
          </Button>
          <Button variant="default" onClick={onCancel} disabled={busy}>
            {t("auth.twoFactor.section.cancel")}
          </Button>
        </Actions>
      </Stack>
    </form>
  );
}

/**
 * The QR code an authenticator app reads: the service's own drawing when it sends one, else drawn here from the
 * `otpauth://` address, so the secret never leaves the page for a QR service.
 */
export function qrSvgOf(setup: TwoFactorSetup): string | null {
  if (setup.qrSvg) return setup.qrSvg;
  if (!setup.otpauthUrl) return null;
  try {
    return renderSVG(setup.otpauthUrl, { ecc: "M", border: 2 });
  } catch {
    return null; // an address too long to draw: the key by hand still works
  }
}

/**
 * The QR code and the key by hand, then a code from the app confirms it. `adapter` confirms the switch-on of a
 * signed-in person; a sign-in that is held until two-factor is on confirms through its own challenge instead.
 */
export function ScanStep({
  adapter,
  setup,
  onCancel,
  onConfirmed,
}: {
  adapter: Pick<TwoFactorAdapter, "codes"> & {
    confirm: (http: typeof api, code: string) => Promise<string[]>;
  };
  setup: TwoFactorSetup;
  onCancel: () => void;
  onConfirmed: (codes: string[]) => void;
}) {
  const t = useT();
  const refusal = useRefusal(adapter);
  const qrSvg = useMemo(() => qrSvgOf(setup), [setup]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(value: string) {
    if (busy || value.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      onConfirmed(await adapter.confirm(api, value));
    } catch (err) {
      setError(refusal(err).message);
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void confirm(code);
      }}
    >
      <Stack gap="md" data-two-factor-step="scan">
        <Text size="sm">{t("auth.twoFactor.section.scan")}</Text>
        {qrSvg ? (
          <Box
            component="img"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`}
            alt={t("auth.twoFactor.section.qrAlt")}
            w={176}
            h={176}
            p={8}
            bg="white"
            style={{ border: "1px solid var(--bb-border)", borderRadius: 12 }}
          />
        ) : null}
        <Stack gap={4}>
          <Text size="xs" c="dimmed">
            {t("auth.twoFactor.section.manual")}
          </Text>
          <Group gap={6} wrap="wrap">
            <Code
              data-two-factor-secret
              style={{ wordBreak: "break-all", fontSize: 13, letterSpacing: "0.04em" }}
            >
              {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
            </Code>
            <CopyButton value={setup.secret}>
              {({ copied, copy }) => (
                <Button
                  variant="subtle"
                  size="compact-sm"
                  onClick={copy}
                  leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                >
                  {copied ? t("auth.twoFactor.section.copied") : t("auth.twoFactor.section.copy")}
                </Button>
              )}
            </CopyButton>
          </Group>
        </Stack>
        <Stack gap={6}>
          <Text size="sm" fw={500}>
            {t("auth.twoFactor.section.confirmLabel")}
          </Text>
          <PinInput
            length={CODE_LENGTH}
            type="number"
            oneTimeCode
            placeholder=""
            styles={PIN_FITS}
            value={code}
            onChange={setCode}
            onComplete={(value) => void confirm(value)}
            error={Boolean(error)}
            getInputProps={(i) => ({ "aria-label": t("auth.verify.digit", { n: i + 1 }) })}
          />
          {error ? (
            <Text size="xs" c="var(--bb-bad)" role="alert">
              {error}
            </Text>
          ) : null}
        </Stack>
        <Actions>
          <Button type="submit" loading={busy} disabled={code.length !== CODE_LENGTH}>
            {t("auth.twoFactor.section.confirm")}
          </Button>
          <Button variant="default" onClick={onCancel} disabled={busy}>
            {t("auth.twoFactor.section.cancel")}
          </Button>
        </Actions>
      </Stack>
    </form>
  );
}

/** The recovery codes, shown once: copy them, download them, then they are gone from the screen. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const t = useT();
  const text = codes.join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "recovery-codes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <Stack gap="md" data-two-factor-step="codes">
      <Text size="sm">{t("auth.twoFactor.section.codesOnce")}</Text>
      <SimpleGrid
        cols={2}
        spacing={6}
        verticalSpacing={6}
        p="sm"
        style={{ border: "1px solid var(--bb-border)", borderRadius: 12, maxWidth: 360 }}
        data-recovery-codes
      >
        {codes.map((c) => (
          <Text key={c} ff="monospace" size="sm">
            {c}
          </Text>
        ))}
      </SimpleGrid>
      <Group gap={8}>
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Button
              variant="default"
              onClick={copy}
              leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            >
              {copied ? t("auth.twoFactor.section.copied") : t("auth.twoFactor.section.copyCodes")}
            </Button>
          )}
        </CopyButton>
        <Button variant="default" onClick={download} leftSection={<IconDownload size={16} />}>
          {t("auth.twoFactor.section.download")}
        </Button>
      </Group>
      <Actions>
        <Button onClick={onDone}>{t("auth.twoFactor.section.saved")}</Button>
      </Actions>
    </Stack>
  );
}

/** Switching off (password and a code or a recovery code) or renewing the recovery codes (password and a code). */
function ChangeStep({
  adapter,
  kind,
  onCancel,
  onDone,
}: {
  adapter: TwoFactorAdapter;
  kind: "disable" | "renew";
  onCancel: () => void;
  onDone: (codes?: string[]) => void;
}) {
  const t = useT();
  const refusal = useRefusal(adapter);
  const [password, setPassword] = useState("");
  const [answer, setAnswer] = useState<SignInAnswer>(NO_SECOND_FACTOR);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ password?: string; code?: string; other?: string }>({});
  // A backend that asks no password (`passwordFree`) takes the code alone.
  const asksPassword = !adapter.passwordFree;
  const ready = (!asksPassword || password.length > 0) && secondFactorReady(answer);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        setErrors({});
        try {
          if (kind === "disable") {
            await adapter.disable(api, { password, ...answer });
            onDone();
          } else {
            // Renewing asks for the app's code only (`allowRecovery` is off), so the answer is a code.
            const code = "code" in answer ? answer.code : "";
            onDone(await adapter.regenerateRecoveryCodes(api, { password, code }));
          }
        } catch (err) {
          const r = refusal(err);
          setErrors(r.field ? { [r.field]: r.message } : { other: r.message });
          // The boxes clear for a new try; a recovery code stays as it was typed.
          setAnswer((now) => ("recoveryCode" in now ? now : NO_SECOND_FACTOR));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Stack gap="md" data-two-factor-step={kind}>
        <Text size="sm">
          {kind === "disable"
            ? t(
                asksPassword
                  ? "auth.twoFactor.section.disableHint"
                  : "auth.twoFactor.section.disableHintCode",
              )
            : t(
                asksPassword
                  ? "auth.twoFactor.section.renewHint"
                  : "auth.twoFactor.section.renewHintCode",
              )}
        </Text>
        {errors.other ? (
          <Text size="sm" c="var(--bb-bad)" role="alert">
            {errors.other}
          </Text>
        ) : null}
        {asksPassword ? (
          <PasswordInput
            label={t("auth.twoFactor.section.password")}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            error={errors.password}
            autoFocus
          />
        ) : null}
        <SecondFactorField
          value={answer}
          onChange={(next) => {
            setErrors({});
            setAnswer(next);
          }}
          error={errors.code}
          allowRecovery={kind === "disable"}
        />
        <Actions>
          <Button type="submit" loading={busy} disabled={!ready}>
            {kind === "disable"
              ? t("auth.twoFactor.section.disableConfirm")
              : t("auth.twoFactor.section.renewConfirm")}
          </Button>
          <Button variant="default" onClick={onCancel} disabled={busy}>
            {t("auth.twoFactor.section.cancel")}
          </Button>
        </Actions>
      </Stack>
    </form>
  );
}
