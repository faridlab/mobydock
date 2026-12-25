import { onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OfflineError } from "@/lib/offline/OfflineError";
import { uploadFile, uploadImage } from "./upload";

/** An upload is a write: offline, it is refused with a sentence before any request. */
describe("uploads while offline", () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it.each([
    ["an image", () => uploadImage(new File(["x"], "a.png"))],
    ["a document", () => uploadFile(new File(["x"], "a.pdf"))],
  ])("refuses %s without asking the server", async (_what, upload) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    onlineManager.setOnline(false);
    await expect(upload()).rejects.toBeInstanceOf(OfflineError);
    expect(fetch).not.toHaveBeenCalled();
  });
});
