import {
  PinInput,
  type PinInputProps,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import type { SignInAnswer } from "@/lib/api/adapters/types";
import { useT } from "@/lib/i18n";
import { PIN_FITS } from "./pinFit";

/** How many digits a code from the authenticator app has. */
export const SECOND_FACTOR_LENGTH = 6;

/** The empty answer: a code from the app, nothing typed yet. */
export const NO_SECOND_FACTOR: SignInAnswer = { code: "" };

/** Whether the answer can be sent: six digits, or a recovery code of any length. */
export function secondFactorReady(answer: SignInAnswer): boolean {
  return "recoveryCode" in answer
    ? answer.recoveryCode.trim().length > 0
    : answer.code.length === SECOND_FACTOR_LENGTH;
}

/**
 * A second step: six code boxes (a phone may fill them from a message), or one of the recovery codes behind a
 * switch. The sign-in's code step, switching two-factor off and renewing the recovery codes all ask this way.
 * Controlled by `value`, whose shape says which one is showing; the switch clears what was typed. `error` is drawn
 * under the field and marks the boxes.
 */
export function SecondFactorField({
  value,
  onChange,
  error,
  label,
  autoFocus,
  size,
  onComplete,
  allowRecovery = true,
  switchClassName,
}: {
  value: SignInAnswer;
  onChange: (next: SignInAnswer) => void;
  error?: string;
  /** Above the code boxes; the app's code label by default, `false` for none (a page that says it already). */
  label?: string | false;
  autoFocus?: boolean;
  /** The size of the code boxes. */
  size?: PinInputProps["size"];
  /** Called with the code once the sixth digit is in. */
  onComplete?: (answer: SignInAnswer) => void;
  /** Whether a recovery code can be used instead; `false` leaves out the switch (the step only takes the app's code). */
  allowRecovery?: boolean;
  /** Gives the switch a look of its own (a signed-out page's link colour) in place of the accent. */
  switchClassName?: string;
}) {
  const t = useT();
  const recovering = "recoveryCode" in value;
  return (
    <Stack gap={6} data-second-factor={recovering ? "recovery" : "code"}>
      {recovering ? (
        <TextInput
          label={t("auth.twoFactor.recoveryLabel")}
          value={value.recoveryCode}
          onChange={(e) => onChange({ recoveryCode: e.currentTarget.value })}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus={autoFocus}
          error={error}
        />
      ) : (
        <>
          {label === false ? null : (
            <Text size="sm" fw={500}>
              {label ?? t("auth.twoFactor.section.codeLabel")}
            </Text>
          )}
          <PinInput
            length={SECOND_FACTOR_LENGTH}
            type="number"
            oneTimeCode
            autoFocus={autoFocus}
            placeholder=""
            size={size}
            styles={PIN_FITS}
            value={value.code}
            onChange={(code) => onChange({ code })}
            onComplete={onComplete ? (code) => onComplete({ code }) : undefined}
            error={Boolean(error)}
            getInputProps={(i) => ({ "aria-label": t("auth.verify.digit", { n: i + 1 }) })}
          />
          {error ? (
            <Text size="xs" c="var(--bb-bad)" role="alert">
              {error}
            </Text>
          ) : null}
        </>
      )}
      {allowRecovery ? (
        <UnstyledButton
          type="button"
          fz="sm"
          c={switchClassName ? undefined : "var(--bb-accent)"}
          className={switchClassName}
          style={{ alignSelf: "flex-start" }}
          onClick={() => onChange(recovering ? { code: "" } : { recoveryCode: "" })}
        >
          {recovering ? t("auth.twoFactor.useApp") : t("auth.twoFactor.useRecovery")}
        </UnstyledButton>
      ) : null}
    </Stack>
  );
}
