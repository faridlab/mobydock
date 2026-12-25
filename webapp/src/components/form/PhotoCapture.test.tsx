import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoCapture } from "./PhotoCapture";

const resize = vi.hoisted(() => vi.fn(async (file: File) => file));
vi.mock("@/lib/image/resizeImage", async (original) => ({
  ...(await original<typeof import("@/lib/image/resizeImage")>()),
  resizeImage: resize,
}));

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  resize.mockClear();
});

const draw = (value: File | null, onChange = vi.fn(), error?: string) =>
  render(
    <MantineProvider>
      <PhotoCapture value={value} onChange={onChange} label="Proof photo" error={error} />
    </MantineProvider>,
  );

const jpeg = (name = "door.jpg") => new File(["x"], name, { type: "image/jpeg" });

describe("a photo taken with the phone's camera", () => {
  it("is camera-first: the large button opens the rear camera, the gallery is the smaller way in", () => {
    draw(null);
    const camera = document.querySelector("[data-camera-input]") as HTMLInputElement;
    expect(camera.getAttribute("accept")).toBe("image/*");
    expect(camera.getAttribute("capture")).toBe("environment");
    const gallery = document.querySelector("[data-gallery-input]") as HTMLInputElement;
    expect(gallery.getAttribute("accept")).toBe("image/*");
    expect(gallery.hasAttribute("capture")).toBe(false);
    expect(screen.getByRole("button", { name: "Take a photo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose from the gallery" })).toBeTruthy();
  });

  it("hands over the picture made smaller, from the camera or the gallery", async () => {
    const onChange = vi.fn();
    draw(null, onChange);
    const small = jpeg("small.jpg");
    resize.mockResolvedValueOnce(small);
    fireEvent.change(document.querySelector("[data-camera-input]") as HTMLInputElement, {
      target: { files: [jpeg()] },
    });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(small));
    expect(resize).toHaveBeenCalledWith(expect.any(File), { maxSide: 1600 });

    fireEvent.change(document.querySelector("[data-gallery-input]") as HTMLInputElement, {
      target: { files: [jpeg("gallery.jpg")] },
    });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
  });

  it("shows the photo taken, and lets it be taken again or removed", () => {
    const onChange = vi.fn();
    draw(jpeg(), onChange);
    expect(screen.getByAltText("The photo taken").getAttribute("src")).toBe("blob:photo");
    expect(screen.getByRole("button", { name: "Take it again" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove the photo" }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("says what is wrong under the button", () => {
    draw(null, vi.fn(), "Add the proof photo.");
    expect(screen.getByRole("alert").textContent).toBe("Add the proof photo.");
  });

  it("does not hand over a HEIC photo the browser could not convert, and says so", async () => {
    const onChange = vi.fn();
    draw(null, onChange);
    // resizeImage returns the file as it came when the browser cannot decode HEIC
    const heic = new File(["x"], "IMG_0001.HEIC", { type: "image/heic" });
    resize.mockResolvedValueOnce(heic);
    fireEvent.change(document.querySelector("[data-gallery-input]") as HTMLInputElement, {
      target: { files: [heic] },
    });
    const message = await screen.findByRole("alert");
    expect(message.textContent).toBe(
      "This browser cannot process HEIC photos. Take the photo with the camera, or save it as a JPG first.",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("catches a HEIC photo the browser names no type for, by its extension", async () => {
    const onChange = vi.fn();
    draw(null, onChange);
    const heic = new File(["x"], "IMG_0002.heif", { type: "" });
    resize.mockResolvedValueOnce(heic);
    fireEvent.change(document.querySelector("[data-camera-input]") as HTMLInputElement, {
      target: { files: [heic] },
    });
    await screen.findByRole("alert");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("hands over a HEIC photo that was converted, as before", async () => {
    const onChange = vi.fn();
    draw(null, onChange);
    const converted = new File(["x"], "IMG_0003.jpg", { type: "image/jpeg" });
    resize.mockResolvedValueOnce(converted);
    fireEvent.change(document.querySelector("[data-gallery-input]") as HTMLInputElement, {
      target: { files: [new File(["x"], "IMG_0003.HEIC", { type: "image/heic" })] },
    });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(converted));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the message when another photo is picked, which is then handed over", async () => {
    const onChange = vi.fn();
    draw(null, onChange);
    const heic = new File(["x"], "IMG_0004.HEIC", { type: "image/heic" });
    resize.mockResolvedValueOnce(heic);
    const gallery = document.querySelector("[data-gallery-input]") as HTMLInputElement;
    fireEvent.change(gallery, { target: { files: [heic] } });
    await screen.findByRole("alert");

    const other = jpeg("other.jpg");
    resize.mockResolvedValueOnce(other);
    fireEvent.change(gallery, { target: { files: [other] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(other));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
