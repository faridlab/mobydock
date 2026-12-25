import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MarkdownInput } from "./MarkdownInput";
import { MarkdownSourceInput } from "./MarkdownSourceInput";
import { RichTextInput } from "./RichTextInput";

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
  // The growing text box listens for fonts loading; jsdom has no font set.
  if (!("fonts" in document)) {
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
    });
  }
});
afterEach(cleanup);

const view = (ui: React.ReactElement) => render(<MantineProvider>{ui}</MantineProvider>);

/** Labels whose `for` names an element the page does not have: what a browser reports as a label with no field. */
const danglingLabels = (root: HTMLElement) =>
  [...root.querySelectorAll("label[for]")].filter(
    (l) => !document.getElementById((l as HTMLLabelElement).htmlFor),
  );

describe("labels of the long-text fields", () => {
  it.each([
    ["rich text", <RichTextInput key="r" label="Description" value="<p>x</p>" />],
    ["markdown", <MarkdownInput key="m" label="Description" value="x" />],
    ["markdown source", <MarkdownSourceInput key="s" label="Description" value="x" />],
  ])("name the %s field after its label and point at nothing missing", (_, ui) => {
    const { container } = view(ui);
    expect(screen.getByRole("textbox", { name: "Description" })).toBeTruthy();
    expect(danglingLabels(container)).toEqual([]);
  });

  it("puts the caret in a rich editor when its label is clicked", async () => {
    view(<RichTextInput label="Description" value="<p>x</p>" />);
    fireEvent.click(screen.getByText("Description"));
    // The editor takes focus on the next frame.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Description" })),
    );
  });

  it("names nothing after a label the field does not have", () => {
    const { container } = view(<RichTextInput value="<p>x</p>" />);
    expect(container.querySelector("[aria-labelledby]")).toBeNull();
  });
});
