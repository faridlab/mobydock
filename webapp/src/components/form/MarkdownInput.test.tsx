import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MarkdownInput } from "./MarkdownInput";

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  // ProseMirror measures the range it renders into; jsdom has no layout.
  Range.prototype.getBoundingClientRect ??= () => ({}) as DOMRect;
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
});

const view = (ui: React.ReactElement) => render(<MantineProvider>{ui}</MantineProvider>);

describe("MarkdownInput", () => {
  it("shows Markdown with its formatting, and a link as plain text", () => {
    const { container } = view(
      <MarkdownInput
        value={
          "## Keunggulan\n\nSelang **fleksibel** dari [toko lain](https://contoh.test)\n\n- Tahan tekanan\n- Mudah dipakai"
        }
      />,
    );
    expect(screen.getByText("Keunggulan").tagName).toBe("H2");
    expect(screen.getByText("fleksibel").tagName).toBe("STRONG");
    expect(container.querySelectorAll(".tiptap li")).toHaveLength(2);
    // Links are not part of this field: the words stay, the address does not.
    expect(container.querySelector(".tiptap a")).toBeNull();
    expect(container.textContent).toContain("toko lain");
  });

  it("never reports a value that was only opened, so an untouched description stays exactly as it was", async () => {
    const onChange = vi.fn();
    // Plain text the editor would write differently (a "•" line, two spaces, no blank lines).
    view(
      <MarkdownInput value={"FITUR:\n• Kuat  dan awet\n* 3 tahun garansi"} onChange={onChange} />,
    );
    await act(async () => {});
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports an edit as Markdown", async () => {
    const onChange = vi.fn();
    view(<MarkdownInput value="Selang fleksibel" onChange={onChange} />);
    // A real press: the button is pressed down, then clicked.
    const list = screen.getByRole("button", { name: "Bulleted list" });
    fireEvent.mouseDown(list);
    fireEvent.click(list);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)?.[0]).toBe("- Selang fleksibel");
  });

  it("offers two heading sizes and no larger one", () => {
    const { container } = view(<MarkdownInput value={"# Judul besar"} />);
    expect(screen.getByRole("button", { name: "Heading" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Subheading" })).toBeTruthy();
    expect(container.querySelector(".tiptap h1")).toBeNull();
  });

  it("stops being editable when disabled", () => {
    const { container } = view(<MarkdownInput value="x" disabled />);
    expect(container.querySelector(".tiptap")?.getAttribute("contenteditable")).toBe("false");
  });
});

/** jsdom lays nothing out: how tall the text stands is set per test, on the box that holds it. */
let textHeight = 0;
const realScrollHeight = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight");
const stand = (px: number) => {
  textHeight = px;
  Object.defineProperty(Element.prototype, "scrollHeight", {
    configurable: true,
    get(this: Element) {
      return this.className.includes("capped") ? textHeight : 0;
    },
  });
};
afterEach(() => {
  if (realScrollHeight) Object.defineProperty(Element.prototype, "scrollHeight", realScrollHeight);
});

describe("MarkdownInput, a long text", () => {
  it("holds a long text to 320px and offers to expand it, then to fold it again", async () => {
    stand(900);
    const { container } = view(<MarkdownInput value={"Baris\n\n".repeat(60)} />);
    const box = container.querySelector("[class*='capped']") as HTMLElement;
    await waitFor(() => expect(box.hasAttribute("data-capped")).toBe(true));

    const expand = screen.getByRole("button", { name: "Expand" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    expect(box.hasAttribute("data-capped")).toBe(false);
    const fold = screen.getByRole("button", { name: "Collapse" });
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(fold);
    expect(box.hasAttribute("data-capped")).toBe(true);
  });

  it("leaves a short text as tall as it is, with nothing to expand", async () => {
    stand(200);
    const { container } = view(<MarkdownInput value="Selang fleksibel" />);
    await act(async () => {});
    expect(container.querySelector("[data-capped]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Expand" })).toBeNull();
  });
});
