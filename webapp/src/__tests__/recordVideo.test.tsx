import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecordGallery } from "@/components/form/RecordGallery";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "@/lib/api/adapters/types";
import { album } from "@/test/fixtures";

vi.mock("@/lib/image/resizeImage", () => ({
  resizeImage: vi.fn(async () => {
    throw new Error("a video is never shrunk");
  }),
}));

/** The shared album fixture's trailer: one video kept as a file of its own under the album. */
const owner: RecordFileOwner = { table: album.name, id: "a1", directory: "albums/trailer" };

function fakeFiles(start: RecordFile[] = []) {
  let rows = [...start];
  let seq = 0;
  const adapter: RecordFilesAdapter = {
    list: vi.fn(async () => rows),
    upload: vi.fn(async (_h, _o: RecordFileOwner, file: File, order: number) => {
      const f = { id: `v${++seq}`, url: `https://cdn/${file.name}`, order };
      rows.push(f);
      return f;
    }),
    remove: vi.fn(async (_h, f: RecordFile) => {
      rows = rows.filter((r) => r.id !== f.id);
    }),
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
        max={1}
        media="video"
        load
        label="Trailer"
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

afterEach(cleanup);

describe("RecordGallery with videos", () => {
  it("draws a stored video as a player, named for a screen reader", async () => {
    const adapter = fakeFiles([{ id: "v0", url: "https://cdn/old.mp4", order: 0 }]);
    draw(adapter);
    const player = await screen.findByLabelText("Video 1");
    expect(player.tagName).toBe("VIDEO");
    expect(player.getAttribute("src")).toBe("https://cdn/old.mp4");
    expect(player.getAttribute("preload")).toBe("metadata");
    expect(screen.getByLabelText("Remove video 1")).toBeTruthy();
    expect(screen.getByText("Replace video")).toBeTruthy();
  });

  it("sends an MP4 as it is, as a video of its owner", async () => {
    const adapter = fakeFiles();
    draw(adapter);
    await screen.findByText("Add video");
    const clip = new File(["x"], "clip.mp4", { type: "video/mp4" });
    await pick(clip);
    await waitFor(() => expect(adapter.upload).toHaveBeenCalled());
    const [, to, sent] = (adapter.upload as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(to).toEqual({ ...owner, kind: "video" });
    expect(sent).toBe(clip);
    expect(await screen.findByLabelText("Video 1")).toBeTruthy();
  });

  it("turns away a file that is not an MP4, or one over the size limit, and says why", async () => {
    const adapter = fakeFiles();
    draw(adapter, { maxBytes: 4 });
    await screen.findByText("Add video");
    await pick(new File(["x"], "photo.jpg", { type: "image/jpeg" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/MP4/);
    await pick(new File(["12345"], "long.mp4", { type: "video/mp4" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/1 KB/));
    expect(adapter.upload).not.toHaveBeenCalled();
  });

  it("replaces the stored video: the new one is kept first, then the old one goes", async () => {
    const adapter = fakeFiles([{ id: "v0", url: "https://cdn/old.mp4", order: 0 }]);
    draw(adapter);
    await screen.findByLabelText("Video 1");
    await pick(new File(["x"], "new.mp4", { type: "video/mp4" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Video 1").getAttribute("src")).toBe("https://cdn/new.mp4"),
    );
    expect(adapter.remove).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "v0" }),
      expect.anything(),
    );
    // The new one takes a free place, so a backend that keeps places unique never refuses it.
    expect((adapter.upload as ReturnType<typeof vi.fn>).mock.calls[0][3]).toBe(1);
  });
});
