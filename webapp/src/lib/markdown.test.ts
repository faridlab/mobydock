import { describe, expect, it } from "vitest";
import { markdownText, parseInline, parseMarkdown, safeHref } from "./markdown";

describe("reading Markdown", () => {
  it("reads headings, paragraphs with their line breaks, and lists", () => {
    const blocks = parseMarkdown(
      "## Pertanyaan umum\n\nBaris satu\nbaris dua\n\n- satu\n- dua\n\n1. a\n2. b",
    );
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list", "list"]);
    expect(blocks[0]).toMatchObject({ type: "heading", level: 2 });
    expect((blocks[1] as { children: { type: string }[] }).children.map((c) => c.type)).toEqual([
      "text",
      "break",
      "text",
    ]);
    expect(blocks[2]).toMatchObject({ ordered: false });
    expect(blocks[3]).toMatchObject({ ordered: true, start: 1 });
  });

  it("reads a heading straight after a paragraph line as a heading", () => {
    expect(parseMarkdown("Intro\n### Barangnya original?").map((b) => b.type)).toEqual([
      "paragraph",
      "heading",
    ]);
  });

  it("reads tables, quotes, rules and code", () => {
    const md = "| Ukuran | Dada |\n|---|---|\n| S | 90 |\n\n> catatan\n\n---\n\n```\nx < y\n```";
    expect(parseMarkdown(md).map((b) => b.type)).toEqual(["table", "quote", "rule", "code"]);
  });

  it("reads bold, italic, code and links, and leaves snake_case alone", () => {
    expect(parseInline("**tebal** dan _miring_ dan `kode`").map((n) => n.type)).toEqual([
      "strong",
      "text",
      "em",
      "text",
      "code",
    ]);
    expect(parseInline("a_b_c")).toEqual([{ type: "text", value: "a_b_c" }]);
    expect(parseInline("2 * 3 * 4")).toEqual([{ type: "text", value: "2 * 3 * 4" }]);
    expect(parseInline("[Kontak](/halaman/kontak)")[0]).toMatchObject({
      type: "link",
      href: "/halaman/kontak",
    });
  });

  it("keeps a link's words but drops an address that could run code", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("https://example.com")).toBe("https://example.com");
    expect(parseInline("[klik](javascript:alert(1))")).toEqual([{ type: "text", value: "klik" }]);
  });

  it("keeps HTML as the characters it is", () => {
    expect(parseInline("<script>alert(1)</script>")).toEqual([
      { type: "text", value: "<script>alert(1)</script>" },
    ]);
  });

  it("gives the plain words for a list cell", () => {
    expect(markdownText("## Pertanyaan umum\n\n**Barangnya** original?\n\n- satu\n- dua")).toBe(
      "Pertanyaan umum Barangnya original? satu dua",
    );
    expect(markdownText("")).toBe("");
  });
});
