/**
 * How the forgot-password page behaves after a link was sent: how long the person waits before asking again. A
 * service that throttles reset links per address (Laravel's password broker allows one in two minutes) is matched
 * here, or a second request in that window would be answered "sent" while nothing went out.
 *
 * ```ts
 * setForgotResendSeconds(120);
 * ```
 */
let resendSeconds = 60;

/** Seconds before "Resend" opens again after a reset link was asked for. */
export function setForgotResendSeconds(seconds: number): void {
  resendSeconds = Math.max(0, Math.round(seconds));
}

/** The wait before "Resend" opens again, in seconds. */
export const forgotResendSeconds = (): number => resendSeconds;

/** How a password reset reaches the person: a mailed link, or a mailed code typed on the reset page. */
export type PasswordResetMode = "link" | "code";

let chosenMode: PasswordResetMode | null = null;

/**
 * Choose how the forgot and reset pages work, whatever the session adapter declares: `code` when the service mails a
 * short code (the person types their address, the code and a new password), `link` for a mailed link. `null` goes
 * back to the adapter's `passwordReset`, which itself defaults to `link`.
 *
 * ```ts
 * setPasswordResetMode("code");
 * ```
 */
export function setPasswordResetMode(mode: PasswordResetMode | null): void {
  chosenMode = mode;
}

/** The mode in force: the product's choice, else what the adapter declares, else `link`. */
export function passwordResetMode(declared?: PasswordResetMode): PasswordResetMode {
  return chosenMode ?? declared ?? "link";
}

let codeLength = 6;

/** How many digits a mailed reset code has (6 by default). */
export function setResetCodeLength(length: number): void {
  codeLength = Math.max(1, Math.round(length));
}

/** The digits a mailed reset code has. */
export const resetCodeLength = (): number => codeLength;

/** What was typed or carried as a code, digits only, never longer than a code. Pure. */
export function resetCodeDigits(value: unknown, length: number = codeLength): string {
  return String(value ?? "")
    .replace(/\D+/g, "")
    .slice(0, length);
}
