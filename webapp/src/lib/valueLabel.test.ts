import { describe, expect, it } from "vitest";
import { humanizeValue, isUuid, valueLabel } from "./valueLabel";

describe("valueLabel", () => {
  it("gives the values a person would misread their own words", () => {
    expect(valueLabel("own_account")).toBe("Paid by the employee");
    expect(valueLabel("company_account")).toBe("Paid by the company");
    expect(valueLabel("self_service")).toBe("Self-service");
    expect(valueLabel("specific_employee")).toBe("A named person");
  });

  it("reads a field's own word where the same value means something else", () => {
    expect(valueLabel("am", "part")).toBe("Morning");
    expect(valueLabel("work", "entry_type")).toBe("Ordinary time");
    expect(valueLabel("work")).toBe("Work");
  });

  it("turns snake_case and shouting into a sentence", () => {
    expect(valueLabel("REJECTED")).toBe("Rejected");
    expect(valueLabel("widower")).toBe("Widower");
    expect(humanizeValue("end_of_contract")).toBe("End of contract");
    expect(valueLabel("PENDING")).toBe("Waiting");
  });

  it("never shows an id or an empty value as words", () => {
    expect(isUuid("97e5b03d-92c5-5a7e-8f64-dd25a636bb4a")).toBe(true);
    expect(valueLabel("97e5b03d-92c5-5a7e-8f64-dd25a636bb4a")).toBe("—");
    expect(valueLabel(null)).toBe("—");
    expect(valueLabel("")).toBe("—");
  });

  it("reads booleans as Yes and No", () => {
    expect(valueLabel(true)).toBe("Yes");
    expect(valueLabel(false)).toBe("No");
  });
});
