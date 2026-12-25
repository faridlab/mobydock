import { afterEach, describe, expect, it, vi } from "vitest";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("./client", () => ({ api: { get } }));

import { downloadFile, saveBlob } from "./download";

afterEach(() => {
  vi.restoreAllMocks();
  get.mockReset();
});

function stubBrowser() {
  const click = vi.fn();
  const created: HTMLAnchorElement[] = [];
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
    const el = realCreate(tag);
    if (tag === "a") {
      el.click = click;
      created.push(el as HTMLAnchorElement);
    }
    return el;
  });
  const urlApi = URL as unknown as {
    createObjectURL: (b: Blob) => string;
    revokeObjectURL: (u: string) => void;
  };
  urlApi.createObjectURL = vi.fn(() => "blob:test");
  urlApi.revokeObjectURL = vi.fn();

  return { click, created, urlApi };
}

describe("saveBlob", () => {
  it("clicks a temporary link named as asked, then lets the URL go", () => {
    const { click, created, urlApi } = stubBrowser();

    saveBlob(new Blob(["x"]), "catalog.ndjson.gz");

    expect(created).toHaveLength(1);
    expect(created[0].download).toBe("catalog.ndjson.gz");
    expect(created[0].href).toBe("blob:test");
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.body.contains(created[0])).toBe(false);
    expect(urlApi.revokeObjectURL).toHaveBeenCalledWith("blob:test");
  });
});

describe("downloadFile", () => {
  it("reads the file through the api client and saves it under the name", async () => {
    const { created } = stubBrowser();
    get.mockReturnValue({ blob: async () => new Blob(["data"]) });

    await downloadFile("api/v1/admin/commerce/reports/exports/1/download", "catalog-1.ndjson.gz");

    expect(get).toHaveBeenCalledWith("api/v1/admin/commerce/reports/exports/1/download");
    expect(created[0].download).toBe("catalog-1.ndjson.gz");
  });

  it("lets a refused download surface to the caller", async () => {
    stubBrowser();
    get.mockReturnValue({ blob: async () => Promise.reject(new Error("403")) });

    await expect(downloadFile("api/v1/x", "x")).rejects.toThrow("403");
  });
});
