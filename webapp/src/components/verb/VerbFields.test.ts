import { describe, expect, it } from "vitest";
import { bodyOf, missingFields, type VerbField } from "./VerbFields";

const fields: VerbField[] = [
  { key: "reference", label: "Reference", kind: "text", required: true },
  { key: "proof", label: "Proof", kind: "file" },
];

describe("a file verb field", () => {
  it("keeps a chosen file in the body and drops an empty one", () => {
    const proof = new File(["x"], "bukti.png");

    expect(bodyOf(fields, { reference: " TRF-1 ", proof })).toEqual({ reference: "TRF-1", proof });
    expect(bodyOf(fields, { reference: "TRF-1", proof: "" })).toEqual({ reference: "TRF-1" });
  });

  it("asks for a required file by name", () => {
    const needed: VerbField[] = [{ ...fields[1], required: true }];

    expect(missingFields(needed, { proof: "" })).toEqual(["Proof"]);
    expect(missingFields(needed, { proof: new File(["x"], "b.png") })).toEqual([]);
  });
});
