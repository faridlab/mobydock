import { describe, expect, it } from "vitest";
import { article, midSentence, sentenceCase } from "./words";

describe("names in sentence case", () => {
  it("lowers every word after the first", () => {
    expect(sentenceCase("Sales Invoice")).toBe("Sales invoice");
    expect(sentenceCase("Is Group")).toBe("Is group");
    expect(sentenceCase("Journal Lines")).toBe("Journal lines");
  });

  it("keeps words that have one spelling, wherever they fall", () => {
    expect(sentenceCase("Utm Source")).toBe("UTM source");
    expect(sentenceCase("Pos Invoices")).toBe("POS invoices");
    expect(sentenceCase("Employee Npwp")).toBe("Employee NPWP");
    expect(sentenceCase("Whatsapp No")).toBe("WhatsApp number");
  });

  it("writes a name mid-sentence without capitalising it", () => {
    expect(`New ${midSentence("Sales Invoice")}`).toBe("New sales invoice");
    expect(`Search ${midSentence("Pos Invoices")}…`).toBe("Search POS invoices…");
  });

  it("leaves a name already in sentence case as it is", () => {
    expect(sentenceCase("Expense claims")).toBe("Expense claims");
    expect(sentenceCase("")).toBe("");
  });

  it("puts the right article before a name", () => {
    expect(`${article("expense")} expense`).toBe("an expense");
    expect(`${article("journal")} journal`).toBe("a journal");
  });
});
