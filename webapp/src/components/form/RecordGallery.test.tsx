import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "@/lib/api/adapters/types";
import { RecordGallery } from "./RecordGallery";

const resize = vi.hoisted(() => vi.fn(async (file: File) => file));
vi.mock("@/lib/image/resizeImage", async (original) => ({
  ...(await original<typeof import("@/lib/image/resizeImage")>()),
  resizeImage: resize,
}));

const owner: RecordFileOwner = { table: "albums", id: "a1", directory: "albums/photo" };
const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

function fakeFiles() {
  const adapter: RecordFilesAdapter = {
    list: vi.fn(async () => [] as RecordFile[]),
    upload: vi.fn(async (_h, _o: RecordFileOwner, file: File, order: number) => ({
      id: `f${order}`,
      url: `https://cdn/${file.name}`,
      order,
    })),
    remove: vi.fn(async () => undefined),
  };
  return adapter;
}

const draw = (
  adapter: RecordFilesAdapter,
  extra: Partial<Parameters<typeof RecordGallery>[0]> = {},
) =>
  render(
    <MantineProvider>
      <RecordGallery
        owner={owner}
        adapter={adapter}
        max={3}
        types={IMAGES}
        label="Photos"
        {...extra}
      />
    </MantineProvider>,
  );

const pick = async (file: File) => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
};

const heic = () => new File(["x"], "IMG_0001.heic", { type: "image/heic" });

afterEach(() => {
  cleanup();
  resize.mockReset();
  resize.mockImplementation(async (file: File) => file);
});

describe("RecordGallery with a HEIC photo", () => {
  it("does not upload a HEIC the browser could not convert, and says so", async () => {
    const adapter = fakeFiles();
    draw(adapter);
    await pick(heic());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("IMG_0001.heic");
    expect(alert.textContent).toContain("cannot convert HEIC");
    expect(resize).toHaveBeenCalledTimes(1);
    expect(adapter.upload).not.toHaveBeenCalled();
  });

  it("does not give a new record a key for a HEIC it refused", async () => {
    const adapter = fakeFiles();
    const ensureOwner = vi.fn(() => owner);
    draw(adapter, { owner: null, ensureOwner });
    await pick(heic());
    await screen.findByRole("alert");
    expect(ensureOwner).not.toHaveBeenCalled();
  });

  it("uploads the JPEG a browser converted a HEIC into", async () => {
    const adapter = fakeFiles();
    const jpeg = new File(["y"], "IMG_0001.jpg", { type: "image/jpeg" });
    resize.mockResolvedValueOnce(jpeg);
    draw(adapter);
    await pick(heic());
    await waitFor(() => expect(adapter.upload).toHaveBeenCalled());
    expect(vi.mocked(adapter.upload).mock.calls[0][2]).toBe(jpeg);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends a HEIC as it is when the field switches shrinking off", async () => {
    const adapter = fakeFiles();
    const file = heic();
    draw(adapter, { resize: false });
    await pick(file);
    await waitFor(() => expect(adapter.upload).toHaveBeenCalled());
    expect(vi.mocked(adapter.upload).mock.calls[0][2]).toBe(file);
    expect(resize).not.toHaveBeenCalled();
  });

  it("clears the message once a later photo goes through", async () => {
    const adapter = fakeFiles();
    draw(adapter);
    await pick(heic());
    await screen.findByRole("alert");
    await pick(new File(["x"], "ok.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(adapter.upload).toHaveBeenCalledTimes(1);
  });
});

describe("RecordGallery's photos", () => {
  const photos: RecordFile[] = [
    { id: "p1", url: "https://cdn/one.jpg", order: 0 },
    { id: "p2", url: "https://cdn/two.jpg", order: 1 },
  ];

  it("opens a photo large when its tile is pressed", async () => {
    draw(fakeFiles(), { initial: photos });
    fireEvent.click(screen.getByRole("button", { name: "View photo 2" }));
    const large = await screen.findByRole("dialog");
    expect(large.querySelector("img")?.getAttribute("src")).toBe("https://cdn/two.jpg");
  });
});
