import { afterEach, describe, expect, it, vi } from "vitest";
import { fitWithin, isHeic, resizeImage, shrinkToFit } from "./resizeImage";

describe("shrinking a photo before it is sent", () => {
  it("brings the longer side down to the bound and keeps the shape", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200, scaled: true });
    expect(fitWithin(1000, 3000, 1600)).toEqual({ width: 533, height: 1600, scaled: true });
    expect(fitWithin(1200, 800, 1600)).toEqual({ width: 1200, height: 800, scaled: false });
  });

  it("sends a file it cannot or need not shrink as it came", async () => {
    const pdf = new File(["%PDF"], "a.pdf", { type: "application/pdf" });
    expect(await resizeImage(pdf)).toBe(pdf);
    // jsdom decodes no images: the photo goes as it is rather than failing.
    const jpg = new File(["x"], "a.jpg", { type: "image/jpeg" });
    expect(await resizeImage(jpg)).toBe(jpg);
  });
});

/** Stands in for the browser's decoder and canvas: a picture of `width` × `height`, drawn and encoded as asked. */
function fakeBrowser(width: number, height: number, encodes = true) {
  const close = vi.fn();
  const create = vi.fn(async () => ({ width, height, close }));
  vi.stubGlobal("createImageBitmap", create);
  const drawImage = vi.fn();
  const toBlob = vi.fn((done: (b: Blob | null) => void, type?: string) =>
    done(encodes ? new Blob(["encoded"], { type }) : null),
  );
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob };
  const real = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag: string) =>
    tag === "canvas" ? (canvas as unknown as HTMLCanvasElement) : real(tag),
  );
  return { create, close, drawImage, toBlob, canvas };
}

describe("a camera photo in a format the service does not take", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("knows a HEIC photo by its type or, when the browser names none, its extension", () => {
    expect(isHeic({ type: "image/heic", name: "a.heic" })).toBe(true);
    expect(isHeic({ type: "image/HEIF", name: "a" })).toBe(true);
    expect(isHeic({ type: "", name: "IMG_0001.HEIC" })).toBe(true);
    expect(isHeic({ type: "application/octet-stream", name: "IMG_0001.heif" })).toBe(true);
    expect(isHeic({ type: "image/jpeg", name: "a.heic" })).toBe(false);
    expect(isHeic({ type: "image/png", name: "a.png" })).toBe(false);
  });

  it("turns a small HEIC photo into a JPEG without scaling it", async () => {
    const b = fakeBrowser(1200, 800);
    const out = await resizeImage(new File(["h"], "IMG_0001.HEIC", { type: "image/heic" }));
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("IMG_0001.jpg");
    expect(b.canvas.width).toBe(1200);
    expect(b.canvas.height).toBe(800);
    expect(b.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.82);
    expect(b.close).toHaveBeenCalled();
  });

  it("turns a HEIC photo with no type into a JPEG and shrinks a large one", async () => {
    const b = fakeBrowser(4032, 3024);
    const out = await resizeImage(new File(["h"], "x.heif", { type: "" }));
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("x.jpg");
    expect([b.canvas.width, b.canvas.height]).toEqual([1600, 1200]);
  });

  it("asks the decoder to stand a rotated photo upright", async () => {
    const b = fakeBrowser(4000, 3000);
    await resizeImage(new File(["j"], "a.jpg", { type: "image/jpeg" }));
    expect(b.create).toHaveBeenCalledWith(expect.any(File), { imageOrientation: "from-image" });
  });

  it("shrinks a large camera JPEG and leaves a small one alone", async () => {
    const b = fakeBrowser(4000, 3000);
    const big = await resizeImage(new File(["j"], "a.jpg", { type: "image/jpeg" }));
    expect(big.type).toBe("image/jpeg");
    expect([b.canvas.width, b.canvas.height]).toEqual([1600, 1200]);
    fakeBrowser(1000, 700);
    const small = new File(["j"], "b.jpg", { type: "image/jpeg" });
    expect(await resizeImage(small)).toBe(small);
  });

  it("sends a HEIC photo as it came when the browser cannot decode it", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => Promise.reject(new Error("unsupported"))),
    );
    const heic = new File(["h"], "a.heic", { type: "image/heic" });
    expect(await resizeImage(heic)).toBe(heic);
  });

  it("decodes a HEIC photo through an image element when a bitmap cannot be made of it", async () => {
    const b = fakeBrowser(1000, 700);
    b.create.mockRejectedValueOnce(new Error("unsupported"));
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = 3000;
        naturalHeight = 2000;
        src = "";
        decode = async () => undefined;
      },
    );
    URL.createObjectURL = vi.fn(() => "blob:heic");
    URL.revokeObjectURL = vi.fn();
    const out = await resizeImage(new File(["h"], "a.heic", { type: "image/heic" }));
    expect(out.type).toBe("image/jpeg");
    expect([b.canvas.width, b.canvas.height]).toEqual([1600, 1067]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:heic");
  });

  it("sends a HEIC photo as it came when it cannot be encoded", async () => {
    fakeBrowser(1000, 700, false);
    const heic = new File(["h"], "a.heic", { type: "image/heic" });
    expect(await resizeImage(heic)).toBe(heic);
  });
});

describe("a photo over the size a service takes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const photo = (bytes: number, type = "image/jpeg") =>
    new File([new Uint8Array(bytes)], "a.jpg", { type });

  it("is drawn again, upright, even when its sides are already within the bound", async () => {
    const b = fakeBrowser(2000, 1500);
    const out = await shrinkToFit(photo(2000), 1000, { maxSide: 3000 });
    expect(out.size).toBeLessThanOrEqual(1000);
    expect([b.canvas.width, b.canvas.height]).toEqual([2000, 1500]);
    expect(b.create).toHaveBeenCalledWith(expect.any(File), { imageOrientation: "from-image" });
  });

  it("leaves a file under the limit, a HEIC photo and a PDF as they came", async () => {
    fakeBrowser(5000, 4000);
    for (const file of [photo(1000), photo(2000, "image/heic"), photo(2000, "application/pdf")])
      expect(await shrinkToFit(file, 1000, { maxSide: 3000 })).toBe(file);
  });

  it("tries smaller sides, and gives the file back when none fits", async () => {
    const b = fakeBrowser(5000, 4000);
    const file = photo(10);
    expect(await shrinkToFit(file, 3, { maxSide: 3000 })).toBe(file);
    expect(b.toBlob).toHaveBeenCalledTimes(3);
  });
});
