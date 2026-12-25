import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import { parseCsv, readSheet } from "./sheet";

/**
 * A spreadsheet runs a CSV cell that starts like a formula, and these cells hold what people typed, a buyer's or a
 * product's name included.
 */
const cell = (value: unknown) => toCsv(["h"], [[value]]).slice("h\r\n".length);
const back = async (values: string[]) => {
  const file = new File([toCsv(values, [values])], "x.csv", { type: "text/csv" });
  return readSheet(file);
};

describe("text that starts like a formula", () => {
  it.each(["=1+1", "+62 812-3456", "-SUM(A1)", "@cmd", "\t=1", "\r=1"])(
    "is written as text: %j",
    (value) => {
      expect(parseCsv(`h\r\n${cell(value)}`)[1]).toEqual([`'${value}`]);
    },
  );

  it("is written as text in a column title too", () => {
    expect(toCsv(["=A1"], [])).toBe("'=A1");
  });

  it("is quoted around the apostrophe when it holds separators, quotes or line breaks", () => {
    expect(cell('=HYPERLINK("http://x.test","y")')).toBe('"\'=HYPERLINK(""http://x.test"",""y"")"');
    expect(cell("=1\n2")).toBe('"\'=1\n2"');
  });

  // A spreadsheet set to another separator would otherwise start a new cell in the middle of the text.
  it("quotes a semicolon and a tab", () => {
    expect(cell("a;=1+1")).toBe('"a;=1+1"');
    expect(cell("a\t=1+1")).toBe('"a\t=1+1"');
  });
});

describe("numbers and dates", () => {
  it("stay usable as numbers, negative ones too, as numbers or as decimal strings", () => {
    for (const value of [
      -5000,
      -0.5,
      "-5000",
      "-1250.50",
      "+7",
      "-1.500.000,50",
      "1e-3",
      "-2E+5",
    ]) {
      const text = String(value);
      expect(cell(value)).toBe(text.includes(",") ? `"${text}"` : text);
    }
  });

  it("writes a date as it is", () => {
    expect(cell(new Date("2026-01-02T03:04:05Z"))).toBe("2026-01-02T03:04:05.000Z");
    expect(cell("2026-01-02")).toBe("2026-01-02");
  });
});

describe("reading an exported file back", () => {
  it("gives every value as it was", async () => {
    const values = [
      "=1+1",
      "-SUM(A1)",
      "@x",
      "'=kept",
      "''-5",
      "'quoted'",
      "-5000",
      "a;b",
      'c,"d"',
      "e\nf",
    ];
    const read = await back(values);
    expect(read.headers).toEqual(values);
    expect(Object.values(read.rows[0] ?? {})).toEqual(values);
  });

  it("finds the separator when a single column title holds the other one", async () => {
    expect((await back(["a;b;c"])).headers).toEqual(["a;b;c"]);
  });
});
