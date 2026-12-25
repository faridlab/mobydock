import { TimeoutError } from "ky";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The shared transport: a write that meets an expired access token, and the
 * error every failure is turned into. ky sits on global fetch, so stubbing
 * fetch covers every path.
 */

async function freshClient() {
  vi.resetModules();
  const tokenMod = await import("@/auth/tokenStore");
  const clientMod = await import("./client");
  // Imported after the reset, so `instanceof` checks see the client's own classes.
  const { CrudApiError } = await import("@/generated/shared/crud/BaseCrudApiClient");
  const { OfflineError } = await import("@/lib/offline/OfflineError");
  // The reset dropped the loaded words too: the client's own copy of them is fetched before a test reads one.
  await (await import("@/lib/i18n/core")).localeReady();
  const sessionEnded = await import("@/auth/sessionEnded");
  const sentences = await import("./serverSentences");
  return {
    tokenStore: tokenMod.tokenStore,
    CrudApiError,
    OfflineError,
    sessionEnded,
    sentences,
    ...clientMod,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Seen {
  url: string;
  method: string;
  auth: string | null;
  tenant: string | null;
  body: string;
}

/**
 * A service whose access tokens all expired except `fresh`: a data call with
 * any other bearer is answered 401, the refresh route mints `fresh`.
 */
function expiredSession() {
  const seen: Seen[] = [];
  const fetch = vi.fn(async (req: Request) => {
    const body = await req.text();
    seen.push({
      url: req.url,
      method: req.method,
      auth: req.headers.get("Authorization"),
      tenant: req.headers.get("x-tenant-slug"),
      body,
    });
    if (req.url.endsWith("/auth/refresh")) return json({ accessToken: "fresh" });
    if (req.headers.get("Authorization") !== "Bearer fresh") {
      return json({ message: "token expired" }, 401);
    }
    return json({ success: true, data: { id: "r1", echoed: body } });
  });
  vi.stubGlobal("fetch", fetch);
  return { seen, fetch };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a write after the access token expired", () => {
  it("refreshes once and replays the same body", async () => {
    const { tokenStore, api } = await freshClient();
    tokenStore.set("stale");
    const { seen } = expiredSession();

    const res = await api
      .post("api/v1/accounting/journals", { json: { name: "Opening", amount: 12 } })
      .json<{ data: { echoed: string } }>();

    const writes = seen.filter((s) => s.url.endsWith("/accounting/journals"));
    expect(writes).toHaveLength(2);
    expect(writes[0]?.auth).toBe("Bearer stale");
    expect(writes[1]?.auth).toBe("Bearer fresh");
    expect(writes[1]?.method).toBe("POST");
    expect(writes[1]?.body).toBe(writes[0]?.body);
    expect(JSON.parse(res.data.echoed)).toEqual({ name: "Opening", amount: 12 });
    expect(seen.filter((s) => s.url.endsWith("/auth/refresh"))).toHaveLength(1);
  });

  it("replays a generated client's PATCH body with the tenant still named", async () => {
    vi.stubEnv("VITE_TENANT_SLUG", "hrperf");
    const { tokenStore, generatedHttp, API_BASE_URL } = await freshClient();
    tokenStore.set("stale");
    const { seen } = expiredSession();

    const res = await generatedHttp(`${API_BASE_URL}/api/v1/accounting/journals/r1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ posting_date: "2026-10-01" }),
    });

    expect(res.status).toBe(200);
    const writes = seen.filter((s) => s.url.endsWith("/journals/r1"));
    expect(writes).toHaveLength(2);
    expect(writes[1]?.body).toBe(JSON.stringify({ postingDate: "2026-10-01" }));
    expect(writes[1]?.tenant).toBe("hrperf");
  });

  it("refreshes once for writes that fail together", async () => {
    const { tokenStore, api } = await freshClient();
    tokenStore.set("stale");
    const { seen } = expiredSession();

    await Promise.all([
      api.post("api/v1/a/x", { json: { n: 1 } }).json(),
      api.post("api/v1/a/y", { json: { n: 2 } }).json(),
      api.patch("api/v1/a/z", { json: { n: 3 } }).json(),
    ]);

    expect(seen.filter((s) => s.url.endsWith("/auth/refresh"))).toHaveLength(1);
    const retried = seen.filter((s) => s.auth === "Bearer fresh").map((s) => s.body);
    expect(retried.sort()).toEqual(['{"n":1}', '{"n":2}', '{"n":3}']);
  });

  it("does not loop when the refreshed token is refused too", async () => {
    const { tokenStore, api, toApiError } = await freshClient();
    tokenStore.set("stale");
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push(req.url);
        if (req.url.endsWith("/auth/refresh")) return json({ accessToken: "fresh" });
        return json({ message: "no access" }, 401);
      }),
    );

    const err = await api
      .post("api/v1/a/x", { json: { n: 1 } })
      .json()
      .catch((e: unknown) => e);

    expect(toApiError(err).status).toBe(401);
    expect(seen.filter((u) => u.endsWith("/a/x"))).toHaveLength(2);
  });

  it("never retries a failure on its own", async () => {
    const { tokenStore, api } = await freshClient();
    tokenStore.set("a");
    const fetch = vi.fn(async () => json({ message: "down" }, 503));
    vi.stubGlobal("fetch", fetch);
    await expect(api.get("api/v1/a/x").json()).rejects.toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("toApiError", () => {
  it("reads a dropped connection, a timeout and offline as status 0", async () => {
    const { toApiError, OfflineError } = await freshClient();
    expect(toApiError(new TypeError("Failed to fetch")).status).toBe(0);
    expect(toApiError(new TimeoutError(new Request("http://x/"))).status).toBe(0);
    expect(toApiError(new OfflineError()).status).toBe(0);
    expect(toApiError(new DOMException("aborted", "AbortError")).status).toBe(0);
  });

  it("reads a real ky network failure as status 0", async () => {
    const { api, toApiError } = await freshClient();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await api
      .get("api/v1/a/x")
      .json()
      .catch((e: unknown) => e);
    expect(toApiError(err).status).toBe(0);
    expect(toApiError(err).message).toBe("Unable to connect to the server.");
  });

  it("keeps a CrudApiError's status and message", async () => {
    const { toApiError, CrudApiError } = await freshClient();
    const err = toApiError(new CrudApiError("Period is closed", 500, "REQUEST_FAILED"));
    expect(err.status).toBe(500);
    expect(err.message).toBe("Period is closed");
  });

  it("reads an unreadable reply as an unexpected error, not a lost connection", async () => {
    const { toApiError } = await freshClient();
    let parseError: unknown;
    try {
      JSON.parse("<html>");
    } catch (e) {
      parseError = e;
    }
    const err = toApiError(parseError);
    expect(err.status).not.toBe(0);
    expect(err.message).not.toMatch(/connect/i);
    expect(err.message).toContain("JSON");
  });

  it("reads a code fault as an unexpected error carrying its message", async () => {
    const { toApiError } = await freshClient();
    const err = toApiError(new Error("cannot read properties of undefined (reading 'id')"));
    expect(err.status).not.toBe(0);
    expect(err.message).toContain("reading 'id'");
  });
});

describe("getErrorMessage", () => {
  it.each([
    ["en", "Unable to connect to the server."],
    ["id", "Tidak dapat terhubung ke server."],
  ] as const)("says a dropped connection in plain words (%s)", async (locale, words) => {
    const { api, getErrorMessage } = await freshClient();
    await (await import("@/lib/i18n/core")).switchLocale(locale);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await api.post("api/v1/a/x", { json: {} }).catch((e: unknown) => e);
    expect(getErrorMessage(err)).toBe(words);
    expect(getErrorMessage(new TimeoutError(new Request("http://x/")))).toBe(words);
    // The failed load screen knows it by what it is, whatever language its words are in.
    const { friendlyError } = await import("./friendlyError");
    expect(friendlyError(err, "x").kind).toBe("offline");
  });

  it("keeps the words of a refusal and of a fault in the page", async () => {
    const { ApiError, getErrorMessage } = await freshClient();
    expect(getErrorMessage(new ApiError(422, "Period is closed"))).toBe("Period is closed");
    expect(getErrorMessage(new TypeError("x is undefined"))).toBe("x is undefined");
  });
});

describe("the refusal's stable code", () => {
  /** The ApiError a refused call turns into. */
  async function refused(
    client: Awaited<ReturnType<typeof freshClient>>,
    method: "post",
    path: string,
  ) {
    try {
      await client.api[method](path);
    } catch (e) {
      return client.toApiError(e);
    }
    throw new Error("expected the call to be refused");
  }

  it("keeps the code a Problem Details body names, beside the sentence and the field errors", async () => {
    const client = await freshClient();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          {
            type: "https://api.example.test/problems/already_member",
            status: 422,
            code: "already_member",
            detail: "That person is already a member.",
            errors: { email: ["Already a member."] },
          },
          422,
        ),
      ),
    );
    const err = await refused(client, "post", "api/v1/x");
    expect(err.status).toBe(422);
    expect(err.code).toBe("already_member");
    expect(err.message).toBe("That person is already a member.");
    expect(err.fieldErrors).toEqual({ email: "Already a member." });
  });

  it("does not show a bare `Error` title as the sentence, and still prefers a real title or detail", async () => {
    const client = await freshClient();
    const refusedWith = async (body: unknown, status: number) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => json(body, status)),
      );
      return refused(client, "post", "api/v1/x");
    };
    // The service named the refusal's kind but gave no sentence and only the label `Error`.
    const bare = await refusedWith(
      { type: "https://api.example.test/problems/method_not_allowed", title: "Error", status: 405 },
      405,
    );
    expect(bare.status).toBe(405);
    expect(bare.code).toBeUndefined();
    expect(bare.message).toBe("Something went wrong. Please try again.");
    // A title that says something stays the sentence, and a detail wins over any title.
    expect((await refusedWith({ title: "Not found", status: 404 }, 404)).message).toBe("Not found");
    expect((await refusedWith({ title: "Error", detail: "Why.", status: 409 }, 409)).message).toBe(
      "Why.",
    );
  });

  it("reads a code nested under `error` too, and leaves it unset when the service names none", async () => {
    const client = await freshClient();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: { code: "invalid_credentials", message: "No." } }, 401)),
    );
    expect((await refused(client, "post", "api/v1/auth/login")).code).toBe("invalid_credentials");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ message: "Nope" }, 403)),
    );
    expect((await refused(client, "post", "api/v1/x")).code).toBeUndefined();
  });
  it("keeps the code of a rate limit that names one, so a screen can word a lock of its own", async () => {
    const client = await freshClient();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ code: "two_factor_locked", detail: "Wait." }, 429)),
    );
    const err = await refused(client, "post", "api/v1/auth/two-factor/challenge");
    expect(err.status).toBe(429);
    expect(err.code).toBe("two_factor_locked");
  });

  it("announces a refusal that needs two-factor switched on, and no other 403", async () => {
    const client = await freshClient();
    const heard = vi.fn();
    window.addEventListener(client.TWO_FACTOR_ENROLLMENT_EVENT, heard);
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => json({ code: "forbidden", detail: "No." }, 403)),
      );
      await refused(client, "post", "api/v1/x");
      expect(heard).not.toHaveBeenCalled();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          json({ code: "two_factor_enrollment_required", detail: "On first." }, 403),
        ),
      );
      expect((await refused(client, "post", "api/v1/x")).code).toBe(
        "two_factor_enrollment_required",
      );
      expect(heard).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(client.TWO_FACTOR_ENROLLMENT_EVENT, heard);
    }
  });
});

describe("humanizeApiError", () => {
  it("never shows a refused rule by its identifier", async () => {
    const { humanizeApiError } = await import("./client");
    const text = humanizeApiError(
      "This field is already taken under the rule `account_code_taken`",
    );
    expect(text).not.toMatch(/account_code_taken|rule `/);
    expect(text.length).toBeGreaterThan(0);
  });
});

describe("generatedHttp input forms", () => {
  it("takes a string, a URL or a Request as the address", async () => {
    const seen: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (i: RequestInfo | URL) => {
      seen.push(i instanceof Request ? i.url : String(i));
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    try {
      const { generatedHttp } = await import("./client");
      await generatedHttp("http://x.test/api/v1/m/things");
      await generatedHttp(new URL("http://x.test/api/v1/m/things"));
      await generatedHttp(new Request("http://x.test/api/v1/m/things"));
    } finally {
      globalThis.fetch = real;
    }
    expect(seen).toHaveLength(3);
    for (const u of seen) expect(u).toContain("/api/v1/m/things");
    expect(seen.join(" ")).not.toContain("[object");
  });
});

describe("the language every call states", () => {
  it("sends the interface's language, and keeps one a caller sets", async () => {
    const { api } = await freshClient();
    const { switchLocale } = await import("@/lib/i18n/core");
    const heard: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        heard.push(req.headers.get("Accept-Language"));
        return json({ success: true, data: [] });
      }),
    );

    await api.get("api/v1/things").json();
    await switchLocale("id");
    await api.get("api/v1/things").json();
    await api.get("api/v1/things", { headers: { "Accept-Language": "fr" } }).json();

    expect(heard).toEqual(["en", "id", "fr"]);
  });
});

describe("a request cancelled while its 401 is being refreshed", () => {
  /** A service that answers 401 until the token is `fresh`, and holds the refresh until `release` is called. */
  function slowRefresh() {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetch = vi.fn(async (req: Request) => {
      if (req.url.endsWith("/auth/refresh")) {
        await gate;
        return json({ accessToken: "fresh" });
      }
      if (req.headers.get("Authorization") !== "Bearer fresh")
        return json({ message: "expired" }, 401);
      return json({ data: { id: "r1" } });
    });
    vi.stubGlobal("fetch", fetch);
    return { fetch, release };
  }

  const dataCalls = (fetch: ReturnType<typeof vi.fn>) =>
    fetch.mock.calls.filter(([req]) => (req as Request).url.endsWith("/x")).length;

  /** Every unhandled rejection raised while `run` and a moment after it. */
  async function unhandledDuring(run: () => Promise<void>): Promise<unknown[]> {
    const raised: unknown[] = [];
    const on = (reason: unknown) => raised.push(reason);
    process.on("unhandledRejection", on);
    try {
      await run();
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      process.off("unhandledRejection", on);
    }
    return raised;
  }

  it.each([
    ["while the refresh is under way", "during"],
    ["just as the refreshed token arrives", "after"],
  ] as const)(
    "ends as an abort its caller receives, and raises nothing unhandled, %s",
    async (_name, when) => {
      const { tokenStore, api } = await freshClient();
      tokenStore.set("stale");
      const { fetch, release } = slowRefresh();
      const controller = new AbortController();
      let outcome: unknown;

      const raised = await unhandledDuring(async () => {
        const call = api.get("api/v1/x", { signal: controller.signal }).json();
        const settled = call.then(
          () => "resolved",
          (error: unknown) => {
            outcome = error;
            return "rejected";
          },
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (when === "during") {
          controller.abort();
          release();
        } else {
          release();
          controller.abort();
        }
        expect(await settled).toBe("rejected");
      });

      expect((outcome as { name?: string }).name).toBe("AbortError");
      expect(raised).toEqual([]);
      // The original attempt only: nothing is retried for a caller that has gone.
      expect(dataCalls(fetch)).toBe(1);
    },
  );
});

describe("a service's step-up, session-end and error-code answers", () => {
  const refusal = (code: string, status: number) =>
    json({ error: { code, message: "no" } }, status);

  it("asks for a fresh code, then sends the refused call once more with the same body", async () => {
    const { tokenStore, api, setFreshCodeGate } = await freshClient();
    tokenStore.set("a");
    let stamped = false;
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        seen.push(await req.text());
        return stamped ? json({ done: true }) : refusal("fresh_code_required", 403);
      }),
    );
    const ask = vi.fn(async () => {
      stamped = true;
      return true;
    });
    setFreshCodeGate({ code: "fresh_code_required", ask });

    expect(await api.post("v1/items/act", { json: { n: 1 } }).json()).toEqual({ done: true });

    expect(ask).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['{"n":1}', '{"n":1}']);
  });

  it("hands the refusal back in the product's words when the prompt is cancelled", async () => {
    const { tokenStore, api, setFreshCodeGate, sentences, toApiError } = await freshClient();
    tokenStore.set("a");
    const fetch = vi.fn(async () => refusal("fresh_code_required", 403));
    vi.stubGlobal("fetch", fetch);
    sentences.setRefusalTexts([{ code: "fresh_code_required", text: () => "Perlu kode baru." }]);
    setFreshCodeGate({ code: "fresh_code_required", ask: async () => false });

    const err = toApiError(
      await api
        .post("v1/items/act")
        .json()
        .catch((e: unknown) => e),
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(err.status).toBe(403);
    expect(err.code).toBe("fresh_code_required");
    expect(err.message).toBe("Perlu kode baru.");
  });

  it("asks only for the refusal it was told about", async () => {
    const { tokenStore, api, setFreshCodeGate } = await freshClient();
    tokenStore.set("a");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => refusal("permission_required", 403)),
    );
    const ask = vi.fn(async () => true);
    setFreshCodeGate({ code: "fresh_code_required", ask });
    await api
      .post("v1/items/act")
      .json()
      .catch(() => undefined);
    expect(ask).not.toHaveBeenCalled();
  });

  it("still asks for the code when the token had to be refreshed first (a code is kept per token)", async () => {
    const { tokenStore, api, setFreshCodeGate } = await freshClient();
    tokenStore.set("stale");
    let stamped = false;
    const bearers: (string | null)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) => {
        if (req.url.endsWith("/auth/refresh")) return json({ accessToken: "fresh" });
        bearers.push(req.headers.get("Authorization"));
        if (req.headers.get("Authorization") !== "Bearer fresh")
          return refusal("session_refresh_required", 401);
        return stamped ? json({ done: true }) : refusal("fresh_code_required", 403);
      }),
    );
    setFreshCodeGate({
      code: "fresh_code_required",
      ask: async () => {
        stamped = true;
        return true;
      },
    });

    expect(await api.post("v1/items/act", { json: { n: 1 } }).json()).toEqual({ done: true });
    expect(bearers).toEqual(["Bearer stale", "Bearer fresh", "Bearer fresh"]);
  });

  it("refreshes a token that aged out silently: no sign-out, the call goes through", async () => {
    const { tokenStore, api } = await freshClient();
    tokenStore.set("stale");
    const loggedOut = vi.fn();
    window.addEventListener("auth:logout", loggedOut);
    try {
      const { seen } = (() => {
        const seen: string[] = [];
        vi.stubGlobal(
          "fetch",
          vi.fn(async (req: Request) => {
            seen.push(
              `${req.method} ${new URL(req.url).pathname} ${req.headers.get("Authorization")}`,
            );
            if (req.url.endsWith("/auth/refresh")) return json({ access_token: "fresh" });
            return req.headers.get("Authorization") === "Bearer fresh"
              ? json({ items: [] })
              : refusal("session_refresh_required", 401);
          }),
        );
        return { seen };
      })();

      expect(await api.get("v1/items").json()).toEqual({ items: [] });

      expect(loggedOut).not.toHaveBeenCalled();
      expect(tokenStore.getAccess()).toBe("fresh");
      expect(seen.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual([
        "GET /v1/items",
        "POST /api/v1/auth/refresh",
        "GET /v1/items",
      ]);
    } finally {
      window.removeEventListener("auth:logout", loggedOut);
    }
  });

  it("ends the session and notes why when the refresh says the session expired from idleness", async () => {
    const { tokenStore, api, sessionEnded } = await freshClient();
    tokenStore.set("stale");
    sessionEnded.setSessionEndReasons([
      { code: "session_idle_expired", text: () => "Sesimu berakhir." },
    ]);
    const loggedOut = vi.fn();
    window.addEventListener("auth:logout", loggedOut);
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (req: Request) =>
          req.url.endsWith("/auth/refresh")
            ? refusal("session_idle_expired", 401)
            : refusal("session_refresh_required", 401),
        ),
      );

      await expect(api.get("v1/items").json()).rejects.toBeTruthy();

      expect(loggedOut).toHaveBeenCalledTimes(1);
      expect(tokenStore.getAccess()).toBeNull();
      expect(sessionEnded.sessionEndedText()).toBe("Sesimu berakhir.");
    } finally {
      window.removeEventListener("auth:logout", loggedOut);
    }
  });

  it("notes nothing when a refresh is refused for no reason a product worded", async () => {
    const { tokenStore, api, sessionEnded } = await freshClient();
    tokenStore.set("stale");
    sessionEnded.setSessionEndReasons([
      { code: "session_idle_expired", text: () => "Sesimu berakhir." },
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (req: Request) =>
        req.url.endsWith("/auth/refresh") ? refusal("unauthorized", 401) : refusal("x", 401),
      ),
    );
    await api
      .get("v1/items")
      .json()
      .catch(() => undefined);
    expect(sessionEnded.sessionEndedText()).toBeNull();
  });

  it("keeps the code of a rate limit under the error envelope, so a lock is worded as a lock", async () => {
    const { tokenStore, api, toApiError } = await freshClient();
    tokenStore.set("a");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => refusal("MFA_DEVICE_LOCKED", 429)),
    );
    const err = toApiError(
      await api
        .post("v1/items/step-up")
        .json()
        .catch((e: unknown) => e),
    );
    expect(err.status).toBe(429);
    expect(err.code).toBe("MFA_DEVICE_LOCKED");
  });
});
