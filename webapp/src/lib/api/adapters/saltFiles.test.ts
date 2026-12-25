import type { KyInstance } from "ky";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saltFiles, setSaltFilesReorder } from "./saltFiles";

/** A client that answers each call with `body` and keeps what it was asked. */
function client(body: unknown) {
  const answer = { json: async () => body };
  const http = { get: vi.fn(() => answer), post: vi.fn(() => answer), delete: vi.fn(() => answer) };
  return http as typeof http & KyInstance;
}

const owner = { table: "albums", id: "k3y", directory: "albums/photo" };

afterEach(() => setSaltFilesReorder(undefined));

describe("files linked to a record on a salt API", () => {
  it("reads the owner's files from salt's files collection, in their order", async () => {
    const http = client({
      data: [
        { id: "b", fullpath: "https://cdn/b.webp", order: 1, directory: "albums/photo" },
        { id: "a", fullpath: "https://cdn/a.webp", order: 0, directory: "albums/photo" },
        { id: "x", fullpath: "https://cdn/x.webp", order: 0, directory: "albums/cover" },
      ],
    });
    const files = await saltFiles.list(http, owner);
    expect(files.map((f) => [f.id, f.url, f.order])).toEqual([
      ["a", "https://cdn/a.webp", 0],
      ["b", "https://cdn/b.webp", 1],
    ]);
    const [path, opts] = http.get.mock.calls[0] as unknown as [
      string,
      { searchParams: URLSearchParams },
    ];
    expect(path).toBe("api/v1/files");
    expect(Object.fromEntries(opts.searchParams)).toEqual({
      foreign_table: "albums",
      foreign_id: "k3y",
      directory: "albums/photo",
      limit: "100",
    });
  });

  it("uploads one file as multipart, naming its owner, its directory and its place", async () => {
    const http = client({ data: { id: "f1", fullpath: "https://cdn/f1.webp", order: 2 } });
    const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
    const stored = await saltFiles.upload(http, owner, file, 2);
    expect(stored).toEqual({ id: "f1", url: "https://cdn/f1.webp", order: 2 });
    const [path, opts] = http.post.mock.calls[0] as unknown as [string, { body: FormData }];
    expect(path).toBe("api/v1/files");
    expect(opts.body.get("file")).toBe(file);
    expect(
      Object.fromEntries(
        ["directory", "foreign_table", "foreign_id", "type", "order"].map((k) => [
          k,
          opts.body.get(k),
        ]),
      ),
    ).toEqual({
      directory: "albums/photo",
      foreign_table: "albums",
      foreign_id: "k3y",
      type: "image",
      order: "2",
    });
  });

  it("names a video as a video, for an owner whose kind says so", async () => {
    const http = client({ data: { id: "v1", fullpath: "https://cdn/v1.mp4", order: 0 } });
    const file = new File(["x"], "clip.mp4", { type: "video/mp4" });
    await saltFiles.upload(http, { ...owner, kind: "video" }, file, 0);
    const [, opts] = http.post.mock.calls[0] as unknown as [string, { body: FormData }];
    expect(opts.body.get("type")).toBe("video");
    expect(opts.body.get("file")).toBe(file);
  });

  it("removes a file for good, the stored file with it", async () => {
    const http = client({});
    await saltFiles.remove(http, { id: "f/1", url: "" }, owner);
    expect(http.delete).toHaveBeenCalledWith("api/v1/files/f%2F1/delete");
  });

  it("offers a reorder only once the service names its own way to do it", async () => {
    expect(saltFiles.reorder).toBeUndefined();
    const reorder = vi.fn(async () => undefined);
    setSaltFilesReorder(reorder);
    expect(saltFiles.reorder).toBe(reorder);
  });
});
