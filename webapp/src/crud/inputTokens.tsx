import type { ComponentType } from "react";
import { RHFBankAccountInput } from "@/components/form/BankAccountInput";
import { RHFBarcodeInput } from "@/components/form/BarcodeInput";
import { RHFColorPickerInput } from "@/components/form/ColorPickerInput";
import { RHFCronInput } from "@/components/form/CronInput";
import { RHFDateRangeInput } from "@/components/form/DateRangeInput";
import { RHFDimensionInput } from "@/components/form/DimensionInput";
import { RHFDiscountCodeInput } from "@/components/form/DiscountCodeInput";
import { RHFEmailInput } from "@/components/form/EmailInput";
import { RHFInvoiceNumberInput } from "@/components/form/InvoiceNumberInput";
import { RHFIpAddressInput } from "@/components/form/IpAddressInput";
import {
  RHFCurrencyInput,
  RHFDateInput,
  RHFDateTimeInput,
  RHFImageUploadInput,
  RHFNumberInput,
  RHFSwitch,
  RHFTextarea,
  RHFTextInput,
  RHFTimeInput,
} from "@/components/form/inputs";
import { RHFJsonInput } from "@/components/form/JsonInput";
import { LazyRHFMarkdownInput, LazyRHFRichTextInput } from "@/components/form/lazyEditors";
import { RHFMarkdownSourceInput } from "@/components/form/MarkdownSourceInput";
import { RHFNameInput } from "@/components/form/NameInput";
import { RHFNikInput } from "@/components/form/NikInput";
import { RHFNotesInput } from "@/components/form/NotesInput";
import { RHFNpwpInput } from "@/components/form/NpwpInput";
import { RHFOperatingHoursInput } from "@/components/form/OperatingHoursInput";
import { RHFOtpInput } from "@/components/form/OtpInput";
import { RHFPasswordStrengthInput } from "@/components/form/PasswordStrengthInput";
import { RHFPercentageInput } from "@/components/form/PercentageInput";
import { RHFPlateNumberInput } from "@/components/form/PlateNumberInput";
import { RHFPostalCodeInput } from "@/components/form/PostalCodeInput";
import { RHFQuantityStepper } from "@/components/form/QuantityStepper";
import { RHFRatingInput } from "@/components/form/RatingInput";
import { RHFReadOnlyCodeInput } from "@/components/form/ReadOnlyCodeInput";
import { RHFSignaturePad } from "@/components/form/SignaturePad";
import { RHFSocialHandleInput } from "@/components/form/SocialHandleInput";
import { RHFTagsInput } from "@/components/form/TagsInput";
import { RHFTemperatureInput } from "@/components/form/TemperatureInput";
import { RHFUrlInput } from "@/components/form/UrlInput";
import { RHFWeightInput } from "@/components/form/WeightInput";
import { uploadImage } from "@/lib/api/upload";
import { adapt, PhoneFieldInput } from "./adaptInput";
import type { AnyResourceDescriptor, CrudFieldInputProps } from "./types";

/**
 * Image upload field, pre-wired to the generic bucket uploader (`uploadImage` →
 * `POST /api/v1/bucket/uploads`). Kept out of the generic `adapt()` table because
 * the underlying `RHFImageUploadInput` needs the extra `onUpload` prop.
 */
export function ImageUploadField(p: CrudFieldInputProps) {
  return (
    <RHFImageUploadInput
      control={p.control}
      name={p.name}
      label={p.label}
      disabled={p.disabled}
      onUpload={uploadImage}
    />
  );
}

/**
 * STRING TOKEN → specialized input component registry for the CRUD form engine.
 *
 * Why tokens (and not component references): a per-entity field-grouping config is
 * authored as PURE DATA in the generated schema's `// <<< CUSTOM` block (the
 * `<entity>FieldGroups` export). Generated files must not import React/Mantine
 * (enforced by `generated-purity.test.ts`), so a field pins its input by a string
 * token here — never by importing the component. The engine resolves the token at
 * render time (`CrudForm`), with precedence:
 *   `descriptor.fields[].input` (component)  >  group token (this map)
 *   >  field-name regex (`resolveDomainInput`)  >  kind switch (`renderField`).
 *
 * Each entry adapts a generic `RHF*` wrapper to the `CrudFieldInputProps` the engine
 * passes via the shared `adapt` (see ./adaptInput). The component receives
 * control/name/label/disabled; extras it doesn't read are harmless.
 */

const INPUT_TOKENS: Record<string, ComponentType<CrudFieldInputProps>> = {
  // Indonesian / identity
  nik: adapt(RHFNikInput),
  npwp: adapt(RHFNpwpInput),
  plateNumber: adapt(RHFPlateNumberInput),
  postalCode: adapt(RHFPostalCodeInput),
  // contact
  email: adapt(RHFEmailInput),
  phone: PhoneFieldInput,
  url: adapt(RHFUrlInput),
  ipAddress: adapt(RHFIpAddressInput),
  socialHandle: adapt(RHFSocialHandleInput),
  // financial / numeric
  currency: adapt(RHFCurrencyInput),
  percentage: adapt(RHFPercentageInput),
  weight: adapt(RHFWeightInput),
  dimension: adapt(RHFDimensionInput),
  temperature: adapt(RHFTemperatureInput),
  rating: adapt(RHFRatingInput),
  quantity: adapt(RHFQuantityStepper),
  bankAccount: adapt(RHFBankAccountInput),
  discountCode: adapt(RHFDiscountCodeInput),
  invoiceNumber: adapt(RHFInvoiceNumberInput),
  // codes / security
  barcode: adapt(RHFBarcodeInput),
  otp: adapt(RHFOtpInput),
  password: adapt(RHFPasswordStrengthInput),
  cron: adapt(RHFCronInput),
  color: adapt(RHFColorPickerInput),
  readOnlyCode: adapt(RHFReadOnlyCodeInput),
  // temporal
  date: adapt(RHFDateInput),
  dateTime: adapt(RHFDateTimeInput),
  time: adapt(RHFTimeInput),
  dateRange: adapt(RHFDateRangeInput),
  operatingHours: adapt(RHFOperatingHoursInput),
  // text & misc
  text: adapt(RHFTextInput),
  textarea: adapt(RHFTextarea),
  number: adapt(RHFNumberInput),
  switch: adapt(RHFSwitch),
  tags: adapt(RHFTagsInput),
  notes: adapt(RHFNotesInput),
  richText: adapt(LazyRHFRichTextInput),
  markdown: adapt(LazyRHFMarkdownInput),
  markdownSource: adapt(RHFMarkdownSourceInput),
  name: adapt(RHFNameInput),
  json: adapt(RHFJsonInput),
  signature: adapt(RHFSignaturePad),
  imageUpload: ImageUploadField,
};

/** Resolve a group-authored token to its input component (undefined if unknown). */
export function resolveInputToken(token?: string): ComponentType<CrudFieldInputProps> | undefined {
  return token ? INPUT_TOKENS[token] : undefined;
}

/** The tokens whose field holds Markdown: read formatted on a record, edited in a dialog of its own. */
export const MARKDOWN_INPUT_TOKENS: ReadonlySet<string> = new Set(["markdown", "markdownSource"]);

/** Does `field` hold Markdown: pinned to a Markdown input in its group, or given the `markdown` format? */
export function isMarkdownField(d: AnyResourceDescriptor, field: string): boolean {
  if (d.formats?.[field] === "markdown") return true;
  // A group's item is a field, or a row of fields side by side.
  const items = (d.groups ?? []).flatMap((g) =>
    g.fields.flatMap((f): unknown[] => (Array.isArray(f) ? [...f] : [f])),
  );
  return items.some((f) => {
    if (typeof f !== "object" || f === null) return false;
    const { name, input } = f as { name?: unknown; input?: unknown };
    return name === field && typeof input === "string" && MARKDOWN_INPUT_TOKENS.has(input);
  });
}

/** Every valid token name — used by the field-groups guard test. */
export const INPUT_TOKEN_NAMES = Object.keys(INPUT_TOKENS);
