import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MarkdownView } from "./MarkdownView";

afterEach(cleanup);

const view = (source: string) => render(<MarkdownView source={source} />).container;

describe("MarkdownView", () => {
  it("draws Markdown as formatted reading", () => {
    const box = view("## Pertanyaan umum\n\n**Barangnya** original?\n\n- satu\n- dua");
    expect(box.querySelector("h4")?.textContent).toBe("Pertanyaan umum");
    expect(box.querySelector("strong")?.textContent).toBe("Barangnya");
    expect(box.querySelectorAll("li")).toHaveLength(2);
    // The raw marks are gone.
    expect(box.textContent).not.toContain("##");
    expect(box.textContent).not.toContain("**");
  });

  it("shows a <script> as text and never as an element", () => {
    const box = view('Halo <script>alert("x")</script> <img src=x onerror="alert(1)">');
    expect(box.querySelector("script")).toBeNull();
    expect(box.querySelector("img")).toBeNull();
    expect(box.textContent).toContain('<script>alert("x")</script>');
    expect(box.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it("links a safe address only, opening apart from the admin", () => {
    const box = view("[Kontak](https://example.com) dan [jahat](javascript:alert(1))");
    const links = box.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe("https://example.com");
    expect(links[0]?.getAttribute("rel")).toContain("noopener");
    expect(box.textContent).toContain("jahat");
  });

  it("draws a table", () => {
    const box = view("| Ukuran | Dada |\n|---|---|\n| S | 90 |");
    expect(box.querySelectorAll("th")).toHaveLength(2);
    expect(box.querySelector("td")?.textContent).toBe("S");
  });

  it("draws a dash for an empty value", () => {
    expect(view("").textContent).toBe("—");
  });
});
