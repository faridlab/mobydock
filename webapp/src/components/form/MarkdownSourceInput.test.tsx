import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { applyMark, MarkdownSourceInput } from "./MarkdownSourceInput";

beforeAll(() => {
  // The growing text box listens for fonts loading; jsdom has no font set.
  if (!("fonts" in document)) {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
    });
  }
});
afterEach(cleanup);

describe("MarkdownSourceInput", () => {
  it("writes the formatting a button names around the selection", () => {
    const sel = { value: "Halo dunia", start: 5, end: 10 };
    expect(applyMark(sel, "bold", "teks").value).toBe("Halo **dunia**");
    expect(applyMark(sel, "italic", "teks").value).toBe("Halo _dunia_");
    expect(applyMark({ value: "", start: 0, end: 0 }, "bold", "teks")).toEqual({
      value: "**teks**",
      start: 2,
      end: 6,
    });
    expect(applyMark(sel, "link", "teks").value).toBe("Halo [dunia](https://)");
  });

  it("marks the lines a selection touches, and a second press takes the mark off", () => {
    const two = { value: "satu\ndua", start: 0, end: 8 };
    const bulleted = applyMark(two, "bullets", "teks");
    expect(bulleted.value).toBe("- satu\n- dua");
    expect(
      applyMark({ ...bulleted, start: 0, end: bulleted.value.length }, "bullets", "x").value,
    ).toBe("satu\ndua");
    expect(applyMark(two, "numbers", "teks").value).toBe("1. satu\n2. dua");
    expect(applyMark({ value: "Judul", start: 0, end: 0 }, "h2", "x").value).toBe("## Judul");
  });

  it("keeps the text exactly as typed, and previews it with HTML as text", () => {
    function Harness() {
      const [v, setV] = useState("| a | b |\n|---|---|\n| 1 | 2 |\n\n<b>x</b>");
      return <MarkdownSourceInput label="Isi" value={v} onChange={setV} />;
    }
    render(
      <MantineProvider>
        <Harness />
      </MantineProvider>,
    );
    const box = screen.getByLabelText("Isi") as HTMLTextAreaElement;
    expect(box.value).toContain("|---|---|");
    expect(box.rows === 0 || box.getAttribute("rows") !== "1").toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));
    const panel = document.querySelector("[data-markdown]") as HTMLElement;
    expect(panel.querySelector("table")).toBeTruthy();
    expect(panel.querySelector("b")).toBeNull();
    expect(panel.textContent).toContain("<b>x</b>");
  });
});
