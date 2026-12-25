import type { ComponentType } from "react";
import { RHFBankAccountInput } from "@/components/form/BankAccountInput";
import { RHFColorPickerInput } from "@/components/form/ColorPickerInput";
import { RHFCoordinateInput } from "@/components/form/CoordinateInput";
import { RHFCronInput } from "@/components/form/CronInput";
import { RHFEmailInput } from "@/components/form/EmailInput";
import { RHFIpAddressInput } from "@/components/form/IpAddressInput";
import { RHFTimeInput } from "@/components/form/inputs";
import { LazyRHFRichTextInput } from "@/components/form/lazyEditors";
import { RHFNikInput } from "@/components/form/NikInput";
import { RHFNpwpInput } from "@/components/form/NpwpInput";
import { RHFPasswordStrengthInput } from "@/components/form/PasswordStrengthInput";
import { RHFPercentageInput } from "@/components/form/PercentageInput";
import { RHFPlateNumberInput } from "@/components/form/PlateNumberInput";
import { RHFPostalCodeInput } from "@/components/form/PostalCodeInput";
import { RHFRatingInput } from "@/components/form/RatingInput";
import { RHFUrlInput } from "@/components/form/UrlInput";
import { RHFWeightInput } from "@/components/form/WeightInput";
import { adapt, IMAGE_FIELD_RE, PhoneFieldInput } from "./adaptInput";
import { ImageUploadField } from "./inputTokens";
import type { CrudFieldInputProps, FieldKind, FieldMeta } from "./types";

/**
 * Field-name → specialized input auto-wiring for the CRUD form engine, the same
 * idea as the money/datetime heuristics in `fieldRegistry`. ONE ordered table:
 * first entry whose `test` matches the field name (and whose `kinds` includes the
 * field's kind) wins. Kept conservative; a per-resource `descriptor.fields[].input`
 * override always takes precedence (it's applied before `renderField`).
 *
 * Each entry adapts the generic `RHF*` wrapper to the `CrudFieldInputProps` the
 * engine passes (control/name/label/disabled) via the shared `adapt` (see ./adaptInput).
 *
 * Two rules every entry keeps:
 * - Anchor the pattern to whole words of the name. A bare substring hijacks
 *   unrelated fields: "rating" is inside `operating_cost`, "plate" inside
 *   `template_name`. `domainFieldInputs.test.tsx` runs every generated field
 *   name through this table, so a pattern that starts catching new names shows.
 * - An input may format what it shows, but it never drops a typed character,
 *   cuts a value shorter than the schema allows, or clamps a number to a range
 *   the schema does not state. Bounds and lengths are the schema's to check;
 *   an input that silently changed a value saves something nobody typed.
 */
interface Rule {
  test: RegExp;
  kinds: FieldKind[];
  input: ComponentType<CrudFieldInputProps>;
  /** What the schema must also state for the input to fit the field. */
  when?: (meta: FieldMeta) => boolean;
}

// Single-line specialized string inputs must also match the "text" kind:
// `introspect.classify()` returns "text" (not "string") for long strings or
// names like *_address/*_notes (e.g. `email_address`), so gating on "string"
// alone silently routed them to a plain textarea instead of the masked input.
const STRINGY: FieldKind[] = ["string", "text"];

const DOMAIN_INPUTS: Rule[] = [
  // Long-form body copy — the fields that actually hold a document, and the only
  // ones that may hold markup. Anchored at the end so `body_template` (a template
  // name), `body_plaintext` (the deliberately unformatted twin) and
  // `content_hash_id` keep their plain inputs, and so the 260 capped
  // `description` columns are never routed here: HTML in one is corrupt data.
  { test: /(^|_)(body|content)(_html)?$/i, kinds: STRINGY, input: adapt(LazyRHFRichTextInput) },
  { test: /(^|_)nik$|ktp/i, kinds: STRINGY, input: adapt(RHFNikInput) },
  { test: /npwp/i, kinds: STRINGY, input: adapt(RHFNpwpInput) },
  // Anchored on a word boundary: unanchored, "plate" is a substring of TEMPLATE,
  // so `body_template`, `subject_template`, `template_name` and every other
  // template field was being given an Indonesian licence-plate mask.
  {
    test: /(^|_)plate?(_|$)|nomor_polisi/i,
    kinds: STRINGY,
    input: adapt(RHFPlateNumberInput),
  },
  {
    test: /(^|_)(postal_code|kode_pos|zip(_code)?)$/i,
    kinds: STRINGY,
    input: adapt(RHFPostalCodeInput),
  },
  // Image fields get a real upload+preview widget. Require an explicit image/url
  // suffix (`*_url`, `*_image`, `*_photo`) so we DON'T hijack bare string columns
  // named `cover`/`logo`/`image`/`banner` that hold free text, not an asset.
  // MUST precede the generic `url` rule below (which also matches `*_url`).
  { test: IMAGE_FIELD_RE, kinds: STRINGY, input: ImageUploadField },
  { test: /email/i, kinds: STRINGY, input: adapt(RHFEmailInput) },
  {
    test: /phone|whatsapp|telepon|(^|_)hp$|(^|_)no_hp$|mobile/i,
    kinds: STRINGY,
    input: PhoneFieldInput,
  },
  // `regex_url` is a pattern URLs are matched against, not an address: the
  // input's https:// prefix on blur would corrupt it.
  {
    test: /^(?!regex_)(.*_)?url$|(^|_)website(_url)?$|tautan/i,
    kinds: STRINGY,
    input: adapt(RHFUrlInput),
  },
  { test: /(^|_)ip(_address)?$/i, kinds: STRINGY, input: adapt(RHFIpAddressInput) },
  // Only a name that says "bank". A bare `account_number` is a ledger
  // account's code on the chart of accounts ("1100.01") as often as a bank's,
  // and a bank account entity's own number is laid out by its section's
  // bank-account molecule.
  {
    test: /(^|_)bank_account(_number|_no)?$|(^|_)(no_)?rekening$/i,
    kinds: STRINGY,
    input: adapt(RHFBankAccountInput),
  },
  { test: /(^|_)color$|warna|(^|_)hex$/i, kinds: STRINGY, input: adapt(RHFColorPickerInput) },
  { test: /(^|_)cron(_expression|_expr|_schedule)?$/i, kinds: STRINGY, input: adapt(RHFCronInput) },
  // A password a person types — not `password_hash`, which is stored output.
  { test: /(^|_)password$/i, kinds: STRINGY, input: adapt(RHFPasswordStrengthInput) },
  // Time-of-day only (string "HH:mm"). NOT "date": the introspector collapses
  // Zod date/datetime into kind "date", so matching "date" here would hijack a
  // real datetime field (e.g. `jam_mulai`) into a time-only input that mangles
  // the ISO value. Datetime fields fall through to the date switch instead.
  { test: /(^|_)time$|(^|_)jam(_|$)/i, kinds: ["string"], input: adapt(RHFTimeInput) },
  {
    test: /(^|_)(percent|percentage|persen)(_|$)/i,
    kinds: ["number"],
    input: adapt(RHFPercentageInput),
  },
  { test: /(^|_)(weight|berat)(_|$)/i, kinds: ["number"], input: adapt(RHFWeightInput) },
  // A coordinate is written as a map writes it, never grouped like an amount (`pin_latitude`, `lng`).
  {
    test: /(^|_)(latitude|longitude|lat|lng|lon)$/i,
    kinds: ["number"],
    input: adapt(RHFCoordinateInput),
  },
  // A score on stars. Only the name ending in "rating": `operating_cost` holds
  // the letters too, and `rating_value` is a 1–10 answer five stars cannot hold.
  // And only where the schema caps it at five: an uncapped rating (an
  // appraisal's calibrated score) holds values five stars would hide or clamp.
  {
    test: /(^|_)rating$/i,
    kinds: ["number"],
    input: adapt(RHFRatingInput),
    when: (meta) => meta.max === 5,
  },
];

/** The specialized input for a field, or undefined to fall back to the kind switch. */
export function resolveDomainInput(
  meta: FieldMeta,
): ComponentType<CrudFieldInputProps> | undefined {
  return DOMAIN_INPUTS.find(
    (d) => d.kinds.includes(meta.kind) && d.test.test(meta.name) && (d.when?.(meta) ?? true),
  )?.input;
}
