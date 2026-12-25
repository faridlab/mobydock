import { describe, expect, it } from "vitest";
import { id } from "./index";

/** Every string a message holds: a plain string, or each form of a plural. */
function texts(message: unknown): string[] {
  if (typeof message === "string") return [message];
  if (message && typeof message === "object") return Object.values(message).flatMap(texts);
  return [];
}

describe("Indonesian wording", () => {
  it("addresses the reader as kamu, never as Anda", () => {
    const formal = Object.entries(id)
      .filter(([, message]) => texts(message).some((text) => /\bAnda(mu)?\b/i.test(text)))
      .map(([key]) => key);
    expect(formal).toEqual([]);
  });
});
