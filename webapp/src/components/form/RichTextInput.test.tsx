import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Editor } from "@tiptap/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { RichTextInput, richTextExtensions } from "./RichTextInput";
import {
  fileFromDataUrl,
  hasHeldImages,
  imageWidthOf,
  safeImageStyle,
  storeHeldImages,
  styleWithWidth,
  withReachableImages,
} from "./richTextImage";
import { tablesAsLines } from "./richTextPaste";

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

describe("RichTextInput", () => {
  it("renders the value as rich content rather than escaped markup", () => {
    view(<RichTextInput value="<p>Hello <strong>there</strong></p>" />);
    expect(screen.getByText("there").tagName).toBe("STRONG");
  });

  it("writes into an editable surface with no toolbar of its own", () => {
    const { container } = view(<RichTextInput value="<p>x</p>" />);
    const surface = container.querySelector(".tiptap") as HTMLElement;
    expect(surface).toBeTruthy();
    expect(surface.getAttribute("contenteditable")).toBe("true");
    // The formatting bubble is for a selection; nothing is selected on mount, so
    // the field opens as text on a page rather than as a widget in a box.
    expect(screen.queryByLabelText("Bold")).toBeNull();
  });

  it("carries the placeholder that tells you how to make a heading", () => {
    const { container } = view(<RichTextInput value="" placeholder="Write the post…" />);
    expect(container.querySelector("[data-placeholder='Write the post…']")).toBeTruthy();
  });

  it("reports no change until the person edits, even for a value it would write differently", async () => {
    const onChange = vi.fn();
    const { container } = view(
      <RichTextInput value={"<h1>Title</h1>\n<p>\n  a <b>b</b>\n</p>"} onChange={onChange} />,
    );
    await waitFor(() => expect(container.querySelector(".tiptap h1")).toBeTruthy());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("stops being editable when disabled", () => {
    const { container } = view(<RichTextInput value="<p>x</p>" disabled />);
    expect(container.querySelector(".tiptap")?.getAttribute("contenteditable")).toBe("false");
  });

  it("has no toolbar unless asked for one", () => {
    view(<RichTextInput value="<p>x</p>" />);
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  describe("with a toolbar", () => {
    const ready = async (container: HTMLElement) =>
      waitFor(() => expect(container.querySelector(".tiptap")).toBeTruthy());

    it("names every button and says which are on", async () => {
      const { container } = view(<RichTextInput value="<p>x</p>" toolbar />);
      await ready(container);
      const bar = screen.getByRole("toolbar", { name: "Formatting" });
      for (const name of [
        "Bold",
        "Italic",
        "Underline",
        "Strikethrough",
        "Align left",
        "Center",
        "Align right",
        "Justify",
        "Bulleted list",
        "Numbered list",
        "Link",
        "Remove link",
        "Undo",
        "Redo",
      ])
        expect(bar.querySelector(`[aria-label="${name}"]`), name).toBeTruthy();
      expect(screen.getByLabelText("Bold").getAttribute("aria-pressed")).toBe("false");
      // Nothing to undo yet, and no link to remove.
      expect((screen.getByLabelText("Undo") as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByLabelText("Remove link") as HTMLButtonElement).disabled).toBe(true);
    });

    it("offers nothing to undo after opening a value it writes differently", async () => {
      const { container } = view(
        <RichTextInput value={"<h1>Title</h1>\n<p>\n  a <b>b</b>\n</p>"} toolbar />,
      );
      await ready(container);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((screen.getByLabelText("Undo") as HTMLButtonElement).disabled).toBe(true);
    });

    it("formats the text, which the field reports as a change", async () => {
      const onChange = vi.fn();
      const { container } = view(
        <RichTextInput value="<p>hello</p>" toolbar onChange={onChange} />,
      );
      await ready(container);
      fireEvent.click(screen.getByLabelText("Bulleted list"));
      await waitFor(() => expect(onChange).toHaveBeenCalled());
      expect(onChange.mock.calls.at(-1)?.[0]).toContain("<ul>");
      await waitFor(() =>
        expect(screen.getByLabelText("Bulleted list").getAttribute("aria-pressed")).toBe("true"),
      );
    });

    it("aligns a paragraph, kept in the HTML the field reports", async () => {
      const onChange = vi.fn();
      const { container } = view(
        <RichTextInput value="<p>hello</p>" toolbar onChange={onChange} />,
      );
      await ready(container);
      fireEvent.click(screen.getByLabelText("Center"));
      await waitFor(() => expect(onChange).toHaveBeenCalled());
      expect(onChange.mock.calls.at(-1)?.[0]).toContain("text-align: center");
      await waitFor(() =>
        expect(screen.getByLabelText("Center").getAttribute("aria-pressed")).toBe("true"),
      );
    });

    it("reads an aligned paragraph back as it was written", () => {
      view(<RichTextInput value={'<p style="text-align: right">kanan</p>'} />);
      expect(document.querySelector('p[style*="text-align: right"]')).toBeTruthy();
    });

    it("adds a link to a web page, and refuses an address that is not one", async () => {
      const onChange = vi.fn();
      const { container } = view(
        <RichTextInput value="<p>hello</p>" toolbar onChange={onChange} />,
      );
      await ready(container);
      fireEvent.click(screen.getByLabelText("Link"));
      const address = await screen.findByLabelText("Link address");
      fireEvent.change(address, { target: { value: "javascript:alert(1)" } });
      fireEvent.click(screen.getByText("Apply"));
      expect(await screen.findByText(/Enter a web address/)).toBeTruthy();
      expect(onChange).not.toHaveBeenCalled();

      fireEvent.change(address, { target: { value: "example.com" } });
      fireEvent.click(screen.getByText("Apply"));
      await waitFor(() => expect(onChange).toHaveBeenCalled());
      expect(onChange.mock.calls.at(-1)?.[0]).toContain('href="https://example.com/"');
    });

    it("moves along its buttons with the arrow keys", async () => {
      const { container } = view(<RichTextInput value="<p>x</p>" toolbar />);
      await ready(container);
      const bold = screen.getByLabelText("Bold");
      bold.focus();
      fireEvent.keyDown(bold, { key: "ArrowRight" });
      expect(document.activeElement).toBe(screen.getByLabelText("Italic"));
      fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
      expect(document.activeElement).toBe(bold);
      fireEvent.keyDown(bold, { key: "End" });
      expect(document.activeElement).toBe(screen.getByLabelText("Link"));
    });

    it("turns its buttons off with the field, and reports no change when it mounts", async () => {
      const onChange = vi.fn();
      const { container } = view(
        <RichTextInput value={"<p>\n a <b>b</b></p>"} toolbar disabled onChange={onChange} />,
      );
      await ready(container);
      expect((screen.getByLabelText("Bold") as HTMLButtonElement).disabled).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});

describe("RichTextInput pictures and pasted formatting", () => {
  const ready = async (container: HTMLElement) =>
    waitFor(() => expect(container.querySelector(".tiptap")).toBeTruthy());
  const read = (html: string, images = true) => {
    const editor = new Editor({ extensions: richTextExtensions({ images }), content: html });
    const out = editor.getHTML();
    editor.destroy();
    return out;
  };

  it("keeps a picture as it was written, and drops it where the field takes none", () => {
    const img = '<img src="https://shop.test/a.webp" alt="" style="max-width: 100%;">';
    expect(read(`<p>Bor ${img}</p>`)).toBe(`<p>Bor ${img}</p>`);
    // Only what the picture had is written back: no alt or style invented.
    expect(read('<p><img src="https://shop.test/b.png"></p>')).toBe(
      '<p><img src="https://shop.test/b.png"></p>',
    );
    expect(read(`<p>Bor ${img}</p>`, false)).toBe("<p>Bor</p>");
  });

  it("sizes a picture by its style and keeps no other rule", () => {
    expect(imageWidthOf("width: 50%; max-width: 100%;")).toBe(50);
    expect(imageWidthOf("max-width: 100%;")).toBeNull();
    expect(styleWithWidth("max-width: 100%;", 33)).toBe("width: 33%; max-width: 100%;");
    expect(styleWithWidth("width: 33%; border: 0; max-width: 100%;", null)).toBe(
      "max-width: 100%;",
    );
    expect(styleWithWidth("position: fixed; width: 33%;", 50)).toBe("width: 50%; max-width: 100%;");
  });

  it("keeps only a width in percent from a pasted or stored picture's style", () => {
    expect(safeImageStyle(null)).toBeNull();
    expect(safeImageStyle("  ")).toBeNull();
    expect(safeImageStyle("width: 40%; max-width: 100%;")).toBe("width: 40%; max-width: 100%;");
    expect(
      safeImageStyle("position:fixed; top:0; background:url(https://t.test/x); width: 30%"),
    ).toBe("width: 30%; max-width: 100%;");
    expect(safeImageStyle("width: 900px; filter: blur(9px)")).toBe("max-width: 100%;");
    expect(safeImageStyle("width: 400%")).toBe("max-width: 100%;");
  });

  it("reads a stored picture back without the rules it was never allowed", () => {
    expect(
      read('<p><img src="https://shop.test/a.png" style="position:fixed; width: 25%"></p>'),
    ).toBe('<p><img src="https://shop.test/a.png" style="width: 25%; max-width: 100%;"></p>');
  });

  it("leaves out a pasted picture no reader could open", () => {
    const html =
      '<p>a</p><img src="data:image/png;base64,AAA"><img src="file:///C:/x.png"><img src="https://shop.test/c.jpg">';
    const out = withReachableImages(html);
    expect(out).not.toContain("data:");
    expect(out).not.toContain("file:");
    expect(out).toContain("https://shop.test/c.jpg");
  });

  it("keeps the formatting of text pasted from a document or a page, without its classes and styles", () => {
    // Google Docs: a non-bold wrapper, and each run's look in a style.
    const docs =
      '<b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700;">Tebal</span> <span style="font-style:italic;">miring</span> <span style="text-decoration:underline;">garis</span> <span style="text-decoration:line-through;">coret</span></p></b>';
    const fromDocs = read(docs);
    expect(fromDocs).toContain("<strong>Tebal</strong>");
    expect(fromDocs).toContain("<em>miring</em>");
    expect(fromDocs).toContain("<u>garis</u>");
    expect(fromDocs).toContain("<s>coret</s>");
    expect(fromDocs).not.toContain("docs-internal-guid");
    // Word: classes and fonts on every run.
    const word =
      "<p class=MsoNormal><b><span style='font-family:Arial'>Fitur</span></b> <i>utama</i></p><ul><li class=MsoListParagraph>Satu</li></ul><h2 class=x>Spesifikasi</h2>";
    const fromWord = read(word);
    expect(fromWord).toContain("<strong>Fitur</strong>");
    expect(fromWord).toContain("<em>utama</em>");
    expect(fromWord).toContain("<li><p>Satu</p></li>");
    expect(fromWord).toContain("<h2>Spesifikasi</h2>");
    expect(fromWord).not.toMatch(/class=|font-family/);
  });

  it("offers a picture button only where the field takes pictures, and places the stored picture", async () => {
    const plain = view(<RichTextInput value="<p>x</p>" toolbar />);
    await ready(plain.container);
    expect(screen.queryByLabelText("Insert picture")).toBeNull();
    plain.unmount();

    const onChange = vi.fn();
    const uploadImage = vi.fn(async () => "https://shop.test/new.webp");
    const { container } = view(
      <RichTextInput value="<p>x</p>" toolbar onChange={onChange} uploadImage={uploadImage} />,
    );
    await ready(container);
    expect(screen.getByLabelText("Insert picture")).toBeTruthy();
    for (const name of ["Heading", "Subheading", "Quote"])
      expect(screen.getByLabelText(name), name).toBeTruthy();
    const file = new File(["x"], "bor.png", { type: "image/png" });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(uploadImage).toHaveBeenCalledWith(file));
    await waitFor(() =>
      expect(onChange.mock.calls.at(-1)?.[0]).toContain(
        '<img src="https://shop.test/new.webp" alt="" style="max-width: 100%;">',
      ),
    );
  });
});

describe("a pasted picture held inside the HTML", () => {
  it("is stored as a file and kept as a plain address, never as its bytes", async () => {
    const store = vi.fn(async (f: File) => `https://shop.test/${f.name}`);
    const html =
      '<p>Lihat <img src="data:image/png;base64,iVBORw0KGgo="> dan <img src="file:///C:/x.png"></p>';
    expect(hasHeldImages(html)).toBe(true);
    const done = await storeHeldImages(html, store);
    expect(store).toHaveBeenCalledTimes(1);
    const file = store.mock.calls[0]?.[0] as File;
    expect(file.type).toBe("image/png");
    expect(done.html).toContain(
      '<img src="https://shop.test/pasted-image-1.png" style="max-width: 100%;">',
    );
    expect(done.html).not.toContain("data:");
    expect(done.html).not.toContain("file:");
    expect(done.failed).toBe(0);
  });

  it("leaves out a picture that cannot be stored, and says how many", async () => {
    const done = await storeHeldImages(
      '<p><img src="data:image/jpeg;base64,/9j/4AAQ"></p>',
      async () => {
        throw new Error("no");
      },
    );
    expect(done.html).toBe("<p></p>");
    expect(done.failed).toBe(1);
    expect(fileFromDataUrl("data:image/svg+xml;base64,PHN2Zz4=", "x")).toBeNull();
  });
});

describe("a table pasted into the rich text", () => {
  // A spec sheet as a search answer copies it: one row per spec, the label in the first cell.
  const specs =
    "<p><strong>SPESIFIKASI :</strong></p><table><tbody>" +
    "<tr><td>Tegangan Baterai</td><td>18V LXT Li-Ion</td></tr>" +
    "<tr><td><b>Kecepatan Tanpa Beban</b></td><td>9.000 – 13.500 RPM</td></tr>" +
    "<tr><td>Berat Bersih</td><td>3,0 kg (unit saja)</td><td>3,7 kg</td></tr>" +
    "<tr><td></td><td></td></tr></tbody></table>";

  it("becomes one line per row, the label bold and its value after a colon", () => {
    const out = tablesAsLines(specs);
    expect(out).not.toContain("<table");
    expect(out).toContain("<p><strong>Tegangan Baterai</strong> : 18V LXT Li-Ion</p>");
    expect(out).toContain(
      "<p><strong><b>Kecepatan Tanpa Beban</b></strong> : 9.000 – 13.500 RPM</p>",
    );
    expect(out).toContain("<p><strong>Berat Bersih</strong> : 3,0 kg (unit saja) | 3,7 kg</p>");
    // An empty row leaves no empty line.
    expect(out.match(/<p>/g)).toHaveLength(4);
  });

  it("keeps the rows apart in the editor instead of running them together", () => {
    const editor = new Editor({ extensions: richTextExtensions(), content: tablesAsLines(specs) });
    const html = editor.getHTML();
    editor.destroy();
    expect(html).toContain("<p><strong>Tegangan Baterai</strong> : 18V LXT Li-Ion</p>");
    expect(html).not.toMatch(/Li-IonKecepatan/);
  });

  it("makes a heading row bold, and leaves HTML without a table as it was", () => {
    expect(tablesAsLines("<table><tr><th>Spesifikasi</th><th>Nilai</th></tr></table>")).toBe(
      "<p><strong>Spesifikasi | Nilai</strong></p>",
    );
    expect(tablesAsLines("<p>a</p>")).toBe("<p>a</p>");
  });
});

describe("a field naming its own toolbar and paste", () => {
  const ready = async (container: HTMLElement) =>
    waitFor(() => expect(container.querySelector(".tiptap")).toBeTruthy());

  it("offers the tools it names, in its order, and no others", async () => {
    const { container } = view(
      <RichTextInput
        value="<p>x</p>"
        toolbar
        toolbarTools={[["alignLeft", "alignCenter"], ["bold", "italic"], ["undo"]]}
      />,
    );
    await ready(container);
    const bar = screen.getByRole("toolbar", { name: "Formatting" });
    const names = Array.from(bar.querySelectorAll("button")).map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(names).toEqual(["Align left", "Center", "Bold", "Italic", "Undo"]);
    expect(bar.querySelectorAll('[aria-hidden="true"]').length).toBe(2);
  });

  it("lets the field shape pasted HTML before the editor reads it", async () => {
    const onChange = vi.fn();
    const shape = vi.fn((html: string) => html.replace(/<h2>(.*?)<\/h2>/, "<p><b>$1</b></p>"));
    const { container } = view(
      <RichTextInput value="" toolbar onChange={onChange} transformPastedHtml={shape} />,
    );
    await ready(container);
    const surface = container.querySelector(".tiptap") as HTMLElement;
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(paste, {
      clipboardData: {
        types: ["text/html", "text/plain"],
        files: [],
        getData: (t: string) =>
          t === "text/html" ? "<h2>Spesifikasi</h2>" : t === "text/plain" ? "Spesifikasi" : "",
      },
    });
    surface.dispatchEvent(paste);
    await waitFor(() => expect(shape).toHaveBeenCalled());
    await waitFor(() =>
      expect(onChange.mock.calls.at(-1)?.[0]).toContain("<strong>Spesifikasi</strong>"),
    );
    expect(onChange.mock.calls.at(-1)?.[0]).not.toContain("<h2>");
  });
});
