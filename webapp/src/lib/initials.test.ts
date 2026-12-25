import { describe, expect, it } from "vitest";
import { initialsOf, recordInitials } from "./initials";

describe("initialsOf", () => {
  it("takes the first letter of the first two words", () => {
    expect(initialsOf("ayu lestari putri")).toBe("AL");
  });

  it("ignores stray whitespace rather than counting it as a word", () => {
    expect(initialsOf("  Ayu   Lestari ")).toBe("AL");
  });

  it("never splits an emoji or a letter with its accent in two", () => {
    expect(initialsOf("🌸 Bunga")).toBe("🌸B");
    expect(initialsOf("👩‍💻 Dev")).toBe("👩‍💻D");
    expect(initialsOf("e\u0301lan vital")).toBe("E\u0301V");
  });

  it("keeps one letter for a one-word name", () => {
    expect(initialsOf("kopi")).toBe("K");
  });

  it("falls back when there is no word to take a letter of", () => {
    expect(initialsOf("   ")).toBe("");
    expect(initialsOf("", "?")).toBe("?");
  });
});

describe("recordInitials", () => {
  it("names the kind of record when the name is a date or an amount", () => {
    expect(recordInitials("08 Dec 2026 – 09 Dec 2026", "Leave request")).toBe("LR");
    expect(recordInitials("(Rp 18.500.000)", "Payslip")).toBe("P");
  });

  it("skips separators between words", () => {
    expect(recordInitials("Payslip · Rp 18.500.000", "Slip")).toBe("PR");
  });
});
