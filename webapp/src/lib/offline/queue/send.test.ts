import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyOf, sendWithApi } from "./send";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("sendWithApi", () => {
  it("sends a JSON move with the move's key as Idempotency-Key", async () => {
    const seen: { url: string; method: string; key: string | null; body: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push({
          url: req.url,
          method: req.method,
          key: req.headers.get("Idempotency-Key"),
          body: await req.text(),
        });
        return json({ data: {} });
      }),
    );

    await sendWithApi(
      { method: "POST", path: "api/v1/x/1/finish", json: { move_id: "m1" } },
      { entryId: "m1", index: 0, key: "m1" },
    );

    expect(seen).toEqual([
      {
        url: expect.stringMatching(/\/api\/v1\/x\/1\/finish$/),
        method: "POST",
        key: "m1",
        body: '{"move_id":"m1"}',
      },
    ]);
  });

  it("builds a multipart form for a file, and a JSON body for anything else", () => {
    // The form goes to the browser's own fetch; jsdom's form is not one Node's fetch can send, so the body is read here.
    const photo = new Blob(["j"], { type: "image/jpeg" });
    const withFile = bodyOf({ method: "POST", path: "p", form: { photo, kind: "door" } });

    expect(withFile.json).toBeUndefined();
    expect(withFile.body?.get("photo")).toBeInstanceOf(Blob);
    expect(withFile.body?.get("kind")).toBe("door");
    expect(bodyOf({ method: "POST", path: "p", json: { a: 1 } })).toEqual({ json: { a: 1 } });
    expect(bodyOf({ method: "POST", path: "p" })).toEqual({});
  });

  it("throws the service's refusal with its status, code and sentence", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          {
            code: "invalid_transition",
            detail: "This action is not allowed in the current state.",
          },
          409,
        ),
      ),
    );

    await expect(
      sendWithApi(
        { method: "POST", path: "api/v1/x/1/finish" },
        { entryId: "m", index: 0, key: "m" },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "invalid_transition",
      message: "This action is not allowed in the current state.",
    });
  });

  it("throws status 0 when no answer comes, so the queue waits", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    await expect(
      sendWithApi(
        { method: "POST", path: "api/v1/x/1/finish" },
        { entryId: "m", index: 0, key: "m" },
      ),
    ).rejects.toMatchObject({ status: 0 });
  });
});
