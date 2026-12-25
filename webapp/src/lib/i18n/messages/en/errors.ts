import type { Messages } from "../../types";

/**
 * Errors a person reads: the validation table (`lib/errorText.ts`, `{subject}` is "This field" under the field
 * or the field's label away from it), failed requests, failed loads and uploads.
 */
export const errors = {
  "errors.thisField": "This field",
  "errors.thisValue": "This value",

  "errors.required": "{subject} is required",
  // Under a field that names itself, where "This field is required" repeats what its label and star say.
  "errors.requiredShort": "Required",
  "errors.notBlank": "{subject} must not be blank",
  "errors.maxLength": "{subject} must be at most {n} characters",
  "errors.minLength": "{subject} must be at least {n} characters",
  "errors.length": "{subject} must be exactly {n} characters",
  "errors.max": "{subject} must be at most {n}",
  "errors.min": "{subject} must be at least {n}",
  "errors.tooLarge": "{subject} is too large a number",
  "errors.range": "{subject} must be between {lo} and {hi}",
  "errors.positive": "{subject} must be greater than 0",
  "errors.nonNegative": "{subject} must not be negative",
  "errors.wholeNumber": "{subject} must be a whole number",
  "errors.decimal": "{subject} must be a decimal number",
  "errors.pattern": "{subject} does not have the expected form",
  "errors.alphaDash": '{subject} may hold only letters, digits, "_" and "-"',
  "errors.alphaNum": "{subject} may hold only letters and digits",
  "errors.email": "{subject} must be an email address",
  "errors.url": "{subject} must be a full web address, such as https://example.com",
  "errors.fromList": "{subject} must be chosen from the list",
  "errors.date": "{subject} must be a date",
  "errors.datetime": "{subject} must be a date and time",
  "errors.time": "{subject} must be a time of day",
  "errors.ip": "{subject} must be an IP address",
  "errors.invalid": "{subject} is not valid",
  "errors.notOneOf": '"{value}" is not one of {options}',
  "errors.oneOf": "{subject} must be one of {options}",
  "errors.number": "{subject} must be a number",
  "errors.boolean": "{subject} must be yes or no",
  "errors.text": "{subject} must be text",
  "errors.tooManyItems": "{subject} may hold at most {n} items",
  "errors.tooFewItems": "{subject} must hold at least {n} items",
  "errors.unknownField": "{subject} is not part of this record",
  "errors.invalidId": "This link points to a record that cannot exist; check the address",
  "errors.malformedBody": "The request could not be read; reload the page and try again",
  "errors.invalidQuery":
    'The list option "{parameter}" is not valid; clear the filters and sort and try again',
  "errors.notWritable": "{subject} cannot be changed here; it changes through the record's actions",
  "errors.referenceMissing": "{subject} refers to a record that does not exist",
  "errors.stillReferenced": "This record is still used by another record, so it cannot be removed",
  "errors.taken": "{subject} is already used by another record",
  "errors.ruleBroken": "{subject} is not accepted",
  "errors.overlaps": "This record overlaps another one",
  "errors.nameForbidden": "This name is not allowed",
  "errors.expected": "Expected {type}",
  "errors.fieldsRefused": {
    one: "The server could not accept {names}. Check the field marked below.",
    other: "The server could not accept {names}. Check the fields marked below.",
  },

  "errors.api.duplicate":
    "This record already exists — a field that must be unique collides with an existing row.",
  "errors.api.reference":
    "A referenced record is missing or still in use, so this change was rejected.",
  "errors.api.notNull": "A required field is missing.",
  "errors.api.unreachable": "Unable to connect to the server.",
  "errors.api.tooManyRequests": "Too many requests at once. Wait a moment, then try again.",
  "errors.api.generic": "Something went wrong. Please try again.",
  "errors.api.unexpected": "An unexpected error occurred.",
  "errors.api.unexpectedDetail": "An unexpected error occurred: {detail}",
  "errors.offline": "You are offline — nothing can be saved until the connection is back.",

  "errors.load.unreachable": "We couldn't reach the server",
  "errors.load.unreachableBody": "Check your connection, then try again.",
  "errors.load.denied": "You can't see {what}",
  "errors.load.deniedBody":
    "Your account does not have access here. Ask your administrator if you need it.",
  "errors.load.gone": "This was deleted or never existed",
  "errors.load.goneBody":
    "It may have been deleted, or the link may be out of date. Go back to the list and pick again.",
  "errors.load.failed": "We couldn't load {what}",
  "errors.load.failedBody":
    "Try again in a moment. If it keeps happening, tell your administrator.",

  "errors.upload.noBucket": "No shared storage bucket is available to upload to.",
  "errors.upload.noKey": "Upload succeeded but no storage key was returned.",
  "errors.upload.noId": "The file was uploaded but the server returned no file id.",

  // The shared format checks of `lib/validators.ts`, read when a check fails, in the language then in use.
  "errors.check.email": "Invalid email address",
  "errors.check.url": "Invalid URL",
  "errors.check.nameShort": "At least 2 characters",
  "errors.check.nameChars": "Letters, spaces, and . ' - only",
  "errors.check.nik": "NIK must be 16 digits",
  "errors.check.npwp": "NPWP must be 15 digits",
  "errors.check.plate": "Format: B 1234 ABC",
  "errors.check.postalCode": "Postal code must be 5 digits",
  "errors.check.bankAccount": "Account number must be 10–16 digits",
  "errors.check.min0": "Min 0",
  "errors.check.max100": "Max 100",
  "errors.check.weightMin": "Min 0.1 kg",
  "errors.check.weightMax": "Max 50 kg",
  "errors.check.twoDecimals": "At most 2 decimals",
  "errors.check.time": "Use HH:MM (24-hour)",
  "errors.check.ip": "Invalid IP",
  "errors.check.ipOctet": "Each octet must be 0–255",
  "errors.check.hexColor": "Use #RRGGBB",
  "errors.check.cron": "Cron needs 5 or 6 fields",
} satisfies Messages;
