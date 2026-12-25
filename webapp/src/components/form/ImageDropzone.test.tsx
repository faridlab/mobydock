import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { limitsInWords, sortDrop, typesInWords } from "./dropzoneRules";
import { ImageDropzone } from "./ImageDropzone";
import { ImageUploadInput } from "./ImageUploadInput";

beforeAll(() => {
  window.matchMedia ??= ((q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
});

const png = (name: string, bytes = 1000) =>
  new File([new Uint8Array(bytes)], name, { type: "image/png" });
const view = (ui: React.ReactElement) => render(<MantineProvider>{ui}</MantineProvider>);

/** Drops files through the zone's own file input, the way picking them does. */
const drop = async (files: File[]) => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
};

describe("the drop rules", () => {
  it("names the accepted types and limits the way a person says them", () => {
    expect(typesInWords(["image/jpeg", "image/png", "image/webp"])).toBe("JPEG, PNG or WebP");
    expect(typesInWords(["video/mp4"])).toBe("MP4");
    expect(typesInWords(["video/x-matroska"])).toBe("X-MATROSKA");
    expect(
      limitsInWords({
        types: ["image/png"],
        maxBytes: 10 * 1024 * 1024,
        multiple: true,
        remaining: 3,
      }),
    ).toBe("PNG · up to 10 MB each · 3 more fit");
  });

  it("refuses each file with its reason and keeps the rest in order", () => {
    const big = png("big.png", 3 * 1024 * 1024);
    const text = new File(["x"], "notes.txt", { type: "text/plain" });
    const { take, refused } = sortDrop([png("a.png"), text, big, png("b.png"), png("c.png")], {
      types: ["image/png"],
      maxBytes: 2 * 1024 * 1024,
      remaining: 1,
    });
    expect(take.map((f) => f.name)).toEqual(["a.png"]);
    expect(refused).toEqual([
      { name: "notes.txt", why: "not a PNG image" },
      { name: "big.png", why: "larger than 2 MB" },
      { name: "b.png", why: "only 1 more fit" },
      { name: "c.png", why: "only 1 more fit" },
    ]);
  });

  it("takes one file in a single-image drop and says why the others wait", () => {
    const { take, refused } = sortDrop([png("a.png"), png("b.png")], {
      types: ["image/png"],
      maxBytes: 1e7,
      remaining: 1,
      single: true,
    });
    expect(take).toHaveLength(1);
    expect(refused[0]?.why).toBe("one image at a time");
  });

  it("says video, not image, in a zone that takes only videos", () => {
    const clip = (name: string) => new File(["x"], name, { type: "video/mp4" });
    const { take, refused } = sortDrop([png("a.png"), clip("a.mp4"), clip("b.mp4")], {
      types: ["video/mp4"],
      maxBytes: 1e7,
      remaining: 1,
      single: true,
    });
    expect(take.map((f) => f.name)).toEqual(["a.mp4"]);
    expect(refused.map((r) => r.why)).toEqual(["only MP4 videos", "one video at a time"]);
  });
});

describe("ImageDropzone", () => {
  it("uploads dropped images one at a time, in the order they came", async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    const onUpload = vi.fn(
      (f: File) =>
        new Promise<void>((done) => {
          order.push(`start ${f.name}`);
          release = () => {
            order.push(`end ${f.name}`);
            done();
          };
        }),
    );
    const onSettled = vi.fn();
    view(<ImageDropzone multiple onUpload={onUpload} onSettled={onSettled} />);
    await drop([png("one.png"), png("two.png")]);

    expect(screen.getByText("Uploading 1 of 2")).toBeTruthy();
    await act(async () => release());
    await act(async () => release());
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith({ added: 2, failed: 0 }));
    expect(order).toEqual(["start one.png", "end one.png", "start two.png", "end two.png"]);
  });

  it("says why a file was refused before anything is sent", async () => {
    const onUpload = vi.fn(async () => {});
    view(<ImageDropzone multiple remaining={1} onUpload={onUpload} />);
    await drop([png("a.png"), new File(["x"], "notes.txt", { type: "text/plain" }), png("b.png")]);

    expect(screen.getByText("notes.txt").parentElement?.textContent).toContain(
      "not a JPEG, PNG or WebP image",
    );
    expect(screen.getByText("b.png").parentElement?.textContent).toContain("only 1 more fit");
    await waitFor(() => expect(onUpload).toHaveBeenCalledTimes(1));
  });

  it("keeps a failed upload listed with a way to try again", async () => {
    const onUpload = vi
      .fn()
      .mockRejectedValueOnce(new Error("the server is busy"))
      .mockResolvedValueOnce(undefined);
    view(<ImageDropzone onUpload={onUpload} />);
    await drop([png("photo.png")]);

    await screen.findByText("the server is busy");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(onUpload).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("photo.png")).toBeNull());
  });
});

describe("ImageDropzone on a touch screen", () => {
  const screenOf = (touch: boolean) => {
    window.matchMedia = ((q: string) =>
      ({
        matches: touch && q.includes("pointer: coarse"),
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        onchange: null,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList) as typeof window.matchMedia;
  };

  it("asks for a tap where nothing can be dropped, and keeps drop-or-browse for a mouse", () => {
    screenOf(true);
    const touch = view(<ImageDropzone multiple onUpload={async () => {}} />);
    expect(screen.getByText("Tap to add images")).toBeTruthy();
    touch.unmount();

    screenOf(true);
    const own = view(
      <ImageDropzone
        multiple
        label="Drop photos here"
        touchLabel="Tap to add photos"
        onUpload={async () => {}}
      />,
    );
    expect(screen.getByText("Tap to add photos")).toBeTruthy();
    own.unmount();

    screenOf(false);
    view(<ImageDropzone multiple onUpload={async () => {}} />);
    expect(screen.getByText("Drop images here, or browse")).toBeTruthy();
  });
});

describe("ImageDropzone as a small tile", () => {
  it("hands refusals and failures to the screen when it reports them itself", async () => {
    const onProblem = vi.fn();
    const onUpload = vi.fn().mockRejectedValueOnce(new Error("refused by the server"));
    view(<ImageDropzone variant="tile" size={72} onUpload={onUpload} onProblem={onProblem} />);
    await drop([new File(["x"], "notes.txt", { type: "text/plain" })]);
    expect(onProblem).toHaveBeenLastCalledWith("notes.txt: not a JPEG, PNG or WebP image");

    await drop([png("logo.png")]);
    await waitFor(() =>
      expect(onProblem).toHaveBeenLastCalledWith("logo.png: refused by the server"),
    );
    // Reported, so nothing is listed under the tile.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("draws the stored image inside the tile, with the way to replace it", () => {
    view(
      <ImageDropzone
        variant="tile"
        size={72}
        label="Replace"
        preview={<img src="https://img.test/logo.png" alt="Current logo" />}
        onUpload={async () => {}}
      />,
    );
    expect(screen.getByAltText("Current logo")).toBeTruthy();
    expect(screen.getByText("Replace")).toBeTruthy();
  });
});

describe("ImageUploadInput", () => {
  it("adds each uploaded image to the list in multiple mode", async () => {
    let n = 0;
    function Field() {
      const [urls, setUrls] = useState<string[]>([]);
      return (
        <ImageUploadInput
          multiple
          maxFiles={3}
          value={urls}
          onChange={setUrls}
          onUpload={async () => `https://img.test/${++n}.png`}
        />
      );
    }
    view(<Field />);
    await drop([png("a.png"), png("b.png")]);

    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
    expect(screen.getByRole("button", { name: "Remove image 2" })).toBeTruthy();
    // Two of three are used, so the add tile says one more fits.
    expect(screen.getByText(/1 more fits/)).toBeTruthy();
  });
});

describe("the phone's camera and gallery buttons", () => {
  const touchScreen = (on: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: on && /pointer: coarse|max-width:\s*639px/.test(query),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  };

  it("offers the rear camera and the gallery on a phone, and sends what they bring", async () => {
    const original = window.matchMedia;
    touchScreen(true);
    try {
      const onUpload = vi.fn().mockResolvedValue(undefined);
      view(<ImageDropzone multiple camera onUpload={onUpload} />);
      expect(screen.getByRole("button", { name: "Take photo" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Gallery" })).toBeTruthy();

      const cameraInput = document.querySelector("[data-camera-input]") as HTMLInputElement;
      const galleryInput = document.querySelector("[data-gallery-input]") as HTMLInputElement;
      // The camera opens the back of the phone; the gallery takes several photos at once.
      expect(cameraInput.getAttribute("capture")).toBe("environment");
      expect(galleryInput.multiple).toBe(true);

      await act(async () => {
        fireEvent.change(cameraInput, { target: { files: [png("shot.png")] } });
      });
      await waitFor(() => expect(onUpload).toHaveBeenCalledTimes(1));
      expect((onUpload.mock.calls[0] as [File])[0].name).toBe("shot.png");
    } finally {
      window.matchMedia = original;
    }
  });

  it("draws no buttons on a laptop, nor where the screen did not ask for them", () => {
    const original = window.matchMedia;
    try {
      touchScreen(false);
      const { unmount } = view(<ImageDropzone multiple camera onUpload={vi.fn()} />);
      expect(screen.queryByRole("button", { name: "Take photo" })).toBeNull();
      unmount();
      touchScreen(true);
      view(<ImageDropzone multiple onUpload={vi.fn()} />);
      expect(screen.queryByRole("button", { name: "Take photo" })).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });
});

describe("a photo over the limit, in a zone that shrinks", () => {
  it("is sent smaller instead of refused", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 5000, height: 4000, close() {} }));
    const real = document.createElement.bind(document);
    const canvas = {
      getContext: () => ({ drawImage() {} }),
      toBlob: (done: (b: Blob) => void, type: string) => done(new Blob(["s"], { type })),
    };
    const spy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tag: string) =>
        tag === "canvas" ? (canvas as unknown as HTMLCanvasElement) : real(tag),
      );
    const sent: File[] = [];
    view(
      <ImageDropzone
        maxBytes={500}
        shrinkTo={3000}
        onUpload={async (file) => void sent.push(file)}
      />,
    );
    await drop([png("big.png", 900)]);
    await waitFor(() => expect(sent.map((f) => f.size)).toEqual([1]));
    spy.mockRestore();
    vi.unstubAllGlobals();
  });
});
