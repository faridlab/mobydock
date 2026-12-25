import { describe, expect, it } from "vitest";
import { z } from "zod";
import { splitE164, statesE164, toE164 } from "./phone";

/** Field descriptions as the schema generator emits them, kept inline so the test needs no generated tree. */
const storedAsE164 = z.string().nullable().optional().describe("E.164 format");
const freeTextPhone = z
  .string()
  .nullable()
  .optional()
  .describe("Contact phone (free-text at core — E.164 validation is a party-module concern).");

describe("toE164", () => {
  it("combines dial + national, dropping a leading trunk 0", () => {
    expect(toE164("+62", "0812345678")).toBe("+62812345678");
    expect(toE164("+62", "812345678")).toBe("+62812345678");
  });

  it("strips spaces and punctuation from the national part", () => {
    expect(toE164("+62", "0812 345 678")).toBe("+62812345678");
    expect(toE164("+62", "812-345-678")).toBe("+62812345678");
  });

  it("works for other dial codes", () => {
    expect(toE164("+60", "0123456")).toBe("+60123456");
    expect(toE164("+1", "5551234")).toBe("+15551234");
  });

  it("returns empty for blank input", () => {
    expect(toE164("+62", "")).toBe("");
    expect(toE164("+62", "   ")).toBe("");
    expect(toE164("+62", "0")).toBe("");
  });
});

describe("splitE164", () => {
  it("recovers dial + national from an E.164 string", () => {
    expect(splitE164("+62812345678")).toEqual({ dial: "+62", national: "812345678" });
    expect(splitE164("+60123456")).toEqual({ dial: "+60", national: "123456" });
    expect(splitE164("+15551234")).toEqual({ dial: "+1", national: "5551234" });
  });

  it("matches longer dial codes before shorter ones", () => {
    // "+62" must win over "+6"-like prefixes
    expect(splitE164("+62812").dial).toBe("+62");
  });

  it("treats numbers without + as local under the default dial", () => {
    expect(splitE164("0812345678")).toEqual({ dial: "+62", national: "812345678" });
    expect(splitE164("62812345678")).toEqual({ dial: "+62", national: "812345678" });
    expect(splitE164("812345678")).toEqual({ dial: "+62", national: "812345678" });
  });

  it("tolerates spaces and dashes", () => {
    expect(splitE164("+62 812-345")).toEqual({ dial: "+62", national: "812345" });
  });

  it("returns the default dial and empty national for blank input", () => {
    expect(splitE164("")).toEqual({ dial: "+62", national: "" });
    expect(splitE164("   ")).toEqual({ dial: "+62", national: "" });
  });

  it("round-trips: toE164 ∘ splitE164 is idempotent", () => {
    for (const v of ["+62812345678", "0812345678", "812345678", "+60123456"]) {
      const { dial, national } = splitE164(v);
      const e164 = toE164(dial, national);
      const again = splitE164(e164);
      expect(toE164(again.dial, again.national)).toBe(e164);
    }
  });
});

describe("statesE164", () => {
  it("reads a schema that stores the number as E.164", () => {
    expect(statesE164(storedAsE164.description)).toBe(true);
  });

  it("does not read a free-text phone that only mentions E.164 as checked elsewhere", () => {
    expect(statesE164(freeTextPhone.description)).toBe(false);
  });

  it("does not read a phone the schema says nothing about", () => {
    expect(statesE164(undefined)).toBe(false);
    expect(statesE164("Work phone")).toBe(false);
  });
});
