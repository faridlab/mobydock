import { beforeEach, describe, expect, it, vi } from "vitest";

const put = vi.fn();
vi.mock("@/lib/api/client", () => ({
  api: {
    put: (path: string, options: unknown) => {
      put(path, options);
      return { json: async () => ({ data: [] }) };
    },
  },
}));

import { putOrder } from "./orderEndpoint";

beforeEach(() => put.mockClear());

describe("putting a level in order with the service's order call", () => {
  it("sends the ids of a flat list, first to last, in one PUT", async () => {
    await putOrder("api/v1/admin/commerce/brands")(["b", "a", "c"], { parent: null });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("api/v1/admin/commerce/brands/order", {
      json: { ids: ["b", "a", "c"] },
    });
  });

  it("names the parent of a nested level, and null for the top", async () => {
    const write = putOrder("api/v1/admin/commerce/categories", { tree: true });
    await write(["x", "y"], { parent: "p1" });
    await write(["y", "x"], { parent: null });
    expect(put).toHaveBeenNthCalledWith(1, "api/v1/admin/commerce/categories/order", {
      json: { ids: ["x", "y"], parent_id: "p1" },
    });
    expect(put).toHaveBeenNthCalledWith(2, "api/v1/admin/commerce/categories/order", {
      json: { ids: ["y", "x"], parent_id: null },
    });
  });
});
