import { type ZodErrorMap, type ZodIssueOptionalMessage, z } from "zod";
import { issueWords } from "@/lib/errorText";
import { type MessageKey, t } from "@/lib/i18n/core";

/**
 * Shared validation + format/mask layer for the Indonesian domain — the webapp
 * mirror of the mobile app's `TextFieldValidation.kt`. Pure (no React/Mantine),
 * unit-tested, and the single source for these rules: the custom inputs under
 * `src/components/form/*` import from here, hand-written `@mantine/form` screens
 * (onboarding) call the `validate*` adapters, and generated Zod can be
 * `.extend()`ed with these refinements for UI-only needs.
 *
 * Phone rules live in `./phone`, money rules in `./currency` — reused, not
 * duplicated here.
 */

// ── regexes (exact parity with the mobile rules) ───────────────────────────
export const EMAIL_RE = /^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
export const URL_RE = /^https?:\/\/[a-zA-Z0-9\-._~:/?#[\]@!$&'()*+,;=]+$/;
export const NAME_RE = /^[a-zA-Z\s\-'.]+$/;
export const POSTAL_RE = /^\d{5}$/;
export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** Plate after formatting: 1–2 region letters, 1–4 digits, 1–3 suffix letters. */
export const PLATE_RE = /^[A-Z]{1,2}\s?\d{1,4}\s?[A-Z]{1,3}$/;
export const NPWP_RE = /^\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}$/;
export const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
export const HEX_COLOR_RE = /^#?[0-9A-Fa-f]{6}$/;

// ── small pure helpers ─────────────────────────────────────────────────────
export const digitsOnly = (s: string): string => s.replace(/\D/g, "");

/** Add `https://` when a non-empty URL omits a scheme. */
export function ensureHttps(value: string): string {
  const v = value.trim();
  if (!v) return v;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** Lowercase a social handle and strip a leading `@`. */
export function normalizeHandle(value: string): string {
  return value.trim().toLowerCase().replace(/^@+/, "");
}

/** Group digits in blocks of 4: "1234567890" → "1234 5678 90". */
export function formatBankAccount(value: string): string {
  return digitsOnly(value)
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

/** Mask 15 digits as `XX.XXX.XXX.X-XXX.XXX` (NPWP), progressively as typed. */
export function formatNPWP(value: string): string {
  const d = digitsOnly(value).slice(0, 15);
  let out = d.slice(0, 2);
  if (d.length > 2) out += `.${d.slice(2, 5)}`;
  if (d.length > 5) out += `.${d.slice(5, 8)}`;
  if (d.length > 8) out += `.${d.slice(8, 9)}`;
  if (d.length > 9) out += `-${d.slice(9, 12)}`;
  if (d.length > 12) out += `.${d.slice(12, 15)}`;
  return out;
}

/** Uppercase + space a vehicle plate: "b1234abc" → "B 1234 ABC". */
export function formatPlate(value: string): string {
  const v = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = v.match(/^([A-Z]{0,2})(\d{0,4})([A-Z]{0,3})$/);
  if (!m) return v;
  return [m[1], m[2], m[3]].filter(Boolean).join(" ");
}

/** Clamp a percentage to 0–100 with ≤2 decimals. */
export function parsePercentage(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value * 100) / 100));
}

// ── Zod schemas ─────────────────────────────────────────────────────────────
/**
 * A schema's own wording, read when a check fails and not when this module loads: no language is chosen yet at
 * load, and a switch of language would leave the sentences in the old one. A check that takes its message as text
 * (`.regex`, `.min`, `.max`) is worded through the schema's error map, by the kind of issue it raised; a refinement
 * takes a function (`said`). An issue the map names no key for (a value of the wrong type) keeps Zod's own text,
 * which `zodValidator` then words in the screen's language.
 */
const worded =
  (keys: Partial<Record<ZodIssueOptionalMessage["code"], MessageKey>>): ZodErrorMap =>
  (issue, ctx) => {
    const key = keys[issue.code];
    return { message: key ? t(key) : ctx.defaultError };
  };

/** A refinement's message, read when the refinement fails. */
const said = (key: MessageKey) => () => ({ message: t(key) });

export const emailSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.email" }) })
  .regex(EMAIL_RE);
export const urlSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.url" }) })
  .regex(URL_RE);
export const nameSchema = z
  .string({
    errorMap: worded({
      too_small: "errors.check.nameShort",
      invalid_string: "errors.check.nameChars",
    }),
  })
  .min(2)
  .regex(NAME_RE);
/** 16 digits; optionally validate the 2-digit province prefix (11–94). */
export const nikSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.nik" }) })
  .regex(/^\d{16}$/);
export const npwpSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.npwp" }) })
  .regex(NPWP_RE);
export const plateSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.plate" }) })
  .regex(PLATE_RE);
export const postalCodeSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.postalCode" }) })
  .regex(POSTAL_RE);
export const bankAccountSchema = z
  .string()
  .transform(digitsOnly)
  .refine((d) => d.length >= 10 && d.length <= 16, said("errors.check.bankAccount"));
export const percentageSchema = z
  .number({ errorMap: worded({ too_small: "errors.check.min0", too_big: "errors.check.max100" }) })
  .min(0)
  .max(100);
export const weightSchema = z
  .number({
    errorMap: worded({ too_small: "errors.check.weightMin", too_big: "errors.check.weightMax" }),
  })
  .min(0.1)
  .max(50)
  // Round-trip through 2-decimal rounding instead of `Number.isInteger(n*100)`,
  // which fails on float-representable values (0.07*100 === 7.0000000000000001).
  .refine((n) => Math.round(n * 100) / 100 === n, said("errors.check.twoDecimals"));
export const timeSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.time" }) })
  .regex(TIME_RE);
export const ipv4Schema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.ip" }) })
  .regex(IPV4_RE)
  .refine(
    (s) => s.split(".").every((o) => Number(o) >= 0 && Number(o) <= 255),
    said("errors.check.ipOctet"),
  );
export const hexColorSchema = z
  .string({ errorMap: worded({ invalid_string: "errors.check.hexColor" }) })
  .regex(HEX_COLOR_RE);
/** A cron expression has 5 (standard) or 6 (with seconds) space-separated fields. */
export const cronSchema = z
  .string()
  .refine((s) => [5, 6].includes(s.trim().split(/\s+/).length), said("errors.check.cron"));

// ── `@mantine/form` adapters (string | null) ───────────────────────────────
/**
 * Wrap a Zod schema as a Mantine-form validator. `optional` lets blanks pass. A schema's own message is kept;
 * Zod's stock English is worded in the screen's language.
 */
export function zodValidator<T>(schema: z.ZodType<T>, optional = false) {
  return (value: unknown): string | null => {
    if (optional && (value === "" || value == null)) return null;
    const r = schema.safeParse(value);
    if (r.success) return null;
    const issue = r.error.issues[0];
    return issue ? issueWords(issue, value) : t("table.cell.invalid");
  };
}

export const validateEmail = zodValidator(emailSchema);
export const validateUrl = zodValidator(urlSchema);
export const validateName = zodValidator(nameSchema);
export const validateNik = zodValidator(nikSchema);
export const validateNpwp = zodValidator(npwpSchema);
export const validatePlate = zodValidator(plateSchema);
export const validatePostalCode = zodValidator(postalCodeSchema);
export const validateTime = zodValidator(timeSchema);
export const validateIpv4 = zodValidator(ipv4Schema);
export const validateHexColor = zodValidator(hexColorSchema);
export const validateCron = zodValidator(cronSchema);

// ── password strength ──────────────────────────────────────────────────────
export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: "weak" | "fair" | "good" | "strong";
  checks: { length: boolean; upper: boolean; lower: boolean; digit: boolean; special: boolean };
}

const SPECIAL_RE = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;

/** Score a password 0–4 by length + character-class coverage (mirrors mobile). */
export function passwordStrength(pw: string): PasswordStrength {
  const checks = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    digit: /\d/.test(pw),
    special: SPECIAL_RE.test(pw),
  };
  const met = Object.values(checks).filter(Boolean).length;
  let score: PasswordStrength["score"] = 0;
  if (pw.length >= 10 && met >= 4) score = 4;
  else if (pw.length >= 8 && met >= 3) score = 3;
  else if (pw.length >= 6 && met >= 2) score = 2;
  else if (pw.length > 0) score = 1;
  const label = (["weak", "weak", "fair", "good", "strong"] as const)[score];
  return { score, label, checks };
}
