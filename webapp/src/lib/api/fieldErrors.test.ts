import { describe, expect, it } from "vitest";
import {
  describeFieldErrors,
  fieldErrorsFromMessage,
  fieldErrorsFromViolations,
  recordErrorsOf,
} from "./fieldErrors";

describe("fieldErrorsFromMessage", () => {
  it("names the missing field, as the service words it", () => {
    // Verbatim from POST /api/v1/employee/religions with an empty body.
    const said =
      "Failed to deserialize the JSON body into the target type: missing field `name` at line 1 column 2";
    expect(fieldErrorsFromMessage(said)).toEqual({ name: "This field is required" });
  });

  it("reads the path in front of an unknown enum value, in the form's casing", () => {
    const said =
      "Failed to deserialize the JSON body into the target type: employmentStatus: unknown variant `temp`, expected one of `permanent`, `contract`, `probation` at line 1 column 30";
    expect(fieldErrorsFromMessage(said)).toEqual({
      employment_status: '"temp" is not one of permanent, contract or probation',
    });
  });

  it("reads a wrong type", () => {
    const said =
      'Failed to deserialize the JSON body into the target type: headcount: invalid type: string "two", expected i32 at line 1 column 18';
    expect(fieldErrorsFromMessage(said)).toEqual({
      headcount: "This field must be a whole number",
    });
  });

  it("names a field spelled with an acronym the way the form does", () => {
    const said =
      "Failed to deserialize the JSON body into the target type: missing field `taxIDNumber` at line 1 column 2";
    expect(fieldErrorsFromMessage(said)).toEqual({ tax_id_number: "This field is required" });
  });

  it("leaves any other refusal as the sentence it arrived as", () => {
    expect(fieldErrorsFromMessage("The period is locked")).toBeUndefined();
    expect(
      fieldErrorsFromMessage("Failed to deserialize the JSON body into the target type: EOF"),
    ).toBeUndefined();
  });
});

describe("fieldErrorsFromViolations", () => {
  it("marks each field a refused write names, said under the field", () => {
    // Verbatim shapes from the bench: a field check and a database foreign key.
    expect(
      fieldErrorsFromViolations([
        {
          path: "name",
          code: "max_length",
          params: { max: 80 },
          message: "name must be at most 80 characters",
        },
        {
          path: "district_id",
          code: "reference_missing",
          message: "`district_id` refers to a record that does not exist",
        },
      ]),
    ).toEqual({
      name: "This field must be at most 80 characters",
      district_id: "This field refers to a record that does not exist",
    });
  });

  it("reads a child row's path the way the form names it, and keeps the first rule per field", () => {
    expect(
      fieldErrorsFromViolations([
        { path: "lines/3/amount", code: "positive", message: "amount must be positive" },
        { path: "lines/3/amount", code: "max", message: "amount must be at most 10" },
      ]),
    ).toEqual({ "lines.3.amount": "This field must be greater than 0" });
  });

  it("words a database rule without its identifier", () => {
    expect(
      fieldErrorsFromViolations([
        {
          path: "account_code",
          code: "account_code_taken",
          message: "`account_code` is already taken under the rule `account_code_taken`",
        },
      ]),
    ).toEqual({ account_code: "This value is already used by another record" });
  });

  it("keeps the whole-record rules that came with field errors, for the screen to say", () => {
    const errors = fieldErrorsFromViolations([
      { path: "", code: "unbalanced", message: "The journal does not balance" },
      { path: "amount", code: "non_negative", message: "amount must not be negative" },
    ]);
    expect(errors).toEqual({ amount: "This field must not be negative" });
    expect(recordErrorsOf(errors)).toEqual(["The journal does not balance"]);
    expect(recordErrorsOf({ amount: "x" })).toEqual([]);
  });

  it("leaves a whole-record rule to the message", () => {
    expect(
      fieldErrorsFromViolations([
        { path: "", code: "unbalanced", message: "The journal does not balance" },
      ]),
    ).toBeUndefined();
    expect(fieldErrorsFromViolations(undefined)).toBeUndefined();
  });
});

describe("describeFieldErrors", () => {
  const errors = { options: "Required", tax_id: "Required" };

  it("names a field by its label when the caller has one, in the middle of a sentence", () => {
    const labels: Record<string, string> = { options: "Pilihan Produk", tax_id: "NPWP" };
    expect(describeFieldErrors(errors, (f) => labels[f])).toBe(
      "The server could not accept pilihan produk, NPWP. Check the fields marked below.",
    );
  });

  it("reads a field the caller has no word for off its name", () => {
    expect(describeFieldErrors(errors)).toBe(
      "The server could not accept options, tax. Check the fields marked below.",
    );
    expect(describeFieldErrors(errors, () => undefined)).toBe(describeFieldErrors(errors));
  });
});
