import { afterEach, describe, expect, it, vi } from "vitest";
import { archiveReadable } from "./VectorTiles";

afterEach(() => vi.unstubAllGlobals());

const answer = (status: number) =>
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status } as Response));

describe("reading the archive", () => {
  it("asks for two bytes and accepts a host that answers a partial read", async () => {
    answer(206);
    expect(await archiveReadable("https://tiles.example.com/id.pmtiles")).toBe(true);
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[1].headers).toEqual({ Range: "bytes=0-1" });
  });

  it("refuses a host that ignores the range and would send the whole file", async () => {
    answer(200);
    expect(await archiveReadable("https://tiles.example.com/id.pmtiles")).toBe(false);
  });

  it("refuses a missing file and a blocked request", async () => {
    answer(404);
    expect(await archiveReadable("https://tiles.example.com/id.pmtiles")).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("blocked")));
    expect(await archiveReadable("https://tiles.example.com/id.pmtiles")).toBe(false);
  });
});
