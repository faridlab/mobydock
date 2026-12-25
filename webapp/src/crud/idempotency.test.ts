import { HTTPError } from "ky";
import { expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import { refusalEndsKey } from "./idempotency";

/** What `api.post` rejects with: ky's own error, not an `ApiError`. */
const kyRefusal = (status: number) =>
  new HTTPError(
    new Response(null, { status }),
    new Request("http://store.test/api/v1/admin/commerce/orders/o-1/settle", { method: "POST" }),
    {} as never,
  );

it("ends the key on a refusal, so the corrected figures are a new move", () => {
  expect(refusalEndsKey(kyRefusal(422))).toBe(true);
  expect(refusalEndsKey(new ApiError(422, "refused"))).toBe(true);
});

it("keeps the key while the move is unsettled", () => {
  for (const status of [408, 409, 429, 500]) expect(refusalEndsKey(kyRefusal(status))).toBe(false);
  expect(refusalEndsKey(new TypeError("Failed to fetch"))).toBe(false);
});
