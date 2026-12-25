import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A refusal that carries a sentence a product registered is shown in the product's words; any other sentence
 * passes through as it came. The client is loaded fresh per test so the registry starts empty.
 */

async function freshClient() {
  vi.resetModules();
  const client = await import("./client");
  const sentences = await import("./serverSentences");
  await (await import("@/lib/i18n/core")).localeReady();
  return { ...client, ...sentences };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function refusedWith(client: Awaited<ReturnType<typeof freshClient>>, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => json(body, 422)),
  );
  try {
    await client.api.post("api/v1/x");
  } catch (e) {
    return client.toApiError(e);
  }
  throw new Error("expected the call to be refused");
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("server sentences", () => {
  it("leaves every sentence as it came while nothing is registered", async () => {
    const client = await freshClient();
    expect(client.serverSentenceText("Pick at least one.")).toBe("Pick at least one.");
    const err = await refusedWith(client, {
      message: "Pick at least one.",
      errors: { items: ["Pick at least one."] },
    });
    expect(err.fieldErrors).toEqual({ items: "Pick at least one." });
    expect(err.message).toBe("Pick at least one.");
  });

  it("words a registered sentence under its field and as the message, and leaves others alone", async () => {
    const client = await freshClient();
    client.setServerSentences([
      { sentence: "Pick at least one.", text: () => "Pilih minimal satu." },
    ]);
    const err = await refusedWith(client, {
      message: "Pick at least one. (and 1 more error)",
      errors: { items: ["Pick at least one."], unit: ["Something else."] },
    });
    expect(err.fieldErrors).toEqual({ items: "Pilih minimal satu.", unit: "Something else." });
    expect(err.message).toBe("Pilih minimal satu. (and 1 more error)");
  });

  it("keeps what follows a registered sentence when the sentence has whitespace around it", async () => {
    const client = await freshClient();
    client.setServerSentences([{ sentence: "S.", text: () => "words" }]);
    expect(client.serverSentenceText("  S. (and 2 more errors)")).toBe("words (and 2 more errors)");
    expect(client.serverSentenceText("S. (and 2 more errors)  ")).toBe(
      "words (and 2 more errors)  ",
    );
    expect(client.serverSentenceText("  S.  ")).toBe("words");
  });

  it("reads the words when the refusal arrives, so they follow the language then", async () => {
    const client = await freshClient();
    let words = "one";
    client.setServerSentences([{ sentence: "S.", text: () => words }]);
    expect(client.serverSentenceText("S.")).toBe("one");
    words = "two";
    expect(client.serverSentenceText("S.")).toBe("two");
  });
});

describe("server rule codes", () => {
  /** What a service sends when one rule has a stable code beside its sentence: the field's sentence under `errors`, the code in `violations`. */
  const refusal = (
    violations: unknown[],
    errors: Record<string, string[]> = { items: ["Pick at least one."] },
  ) => ({
    code: "validation_failed",
    detail: "Pick at least one.",
    errors,
    violations,
  });

  it("words a registered code under its field, in place of the sentence that came with it", async () => {
    const client = await freshClient();
    client.setServerRuleTexts([{ code: "pick_one", text: () => "Pilih minimal satu." }]);
    const err = await refusedWith(
      client,
      refusal([{ path: "items", code: "pick_one", message: "Pick at least one." }], {
        items: ["Pick at least one."],
        unit: ["Something else."],
      }),
    );
    expect(err.fieldErrors).toEqual({ items: "Pilih minimal satu.", unit: "Something else." });
    expect(err.message).toBe("Pilih minimal satu.");
  });

  it("hands the rule's values to its words and reads them when the refusal arrives", async () => {
    const client = await freshClient();
    let word = "at most";
    client.setServerRuleTexts([{ code: "too_many", text: (p) => `${word} ${String(p.max)}` }]);
    const violations = [
      { path: "items", code: "too_many", params: { max: 3 }, message: "Too many." },
    ];
    expect((await refusedWith(client, refusal(violations))).fieldErrors).toEqual({
      items: "at most 3",
    });
    word = "paling banyak";
    expect((await refusedWith(client, refusal(violations))).fieldErrors).toEqual({
      items: "paling banyak 3",
    });
  });

  it("keeps the sentence for a code nobody registered, and while nothing is registered", async () => {
    const client = await freshClient();
    const body = refusal([{ path: "items", code: "pick_one", message: "Pick at least one." }]);
    expect((await refusedWith(client, body)).fieldErrors).toEqual({ items: "Pick at least one." });
    client.setServerRuleTexts([{ code: "other_rule", text: () => "Lain." }]);
    expect((await refusedWith(client, body)).fieldErrors).toEqual({ items: "Pick at least one." });
  });

  it("falls back to a registered sentence when the refusal carries no code", async () => {
    const client = await freshClient();
    client.setServerRuleTexts([{ code: "pick_one", text: () => "Pilih minimal satu." }]);
    client.setServerSentences([{ sentence: "Pick at least one.", text: () => "Pilih satu." }]);
    expect(
      (await refusedWith(client, { errors: { items: ["Pick at least one."] } })).fieldErrors,
    ).toEqual({
      items: "Pilih satu.",
    });
  });

  it("lists every violation's field from violations alone, wording the coded ones", async () => {
    const client = await freshClient();
    client.setServerRuleTexts([{ code: "pick_one", text: () => "Pilih minimal satu." }]);
    const err = await refusedWith(client, {
      violations: [
        { path: "items", code: "pick_one", message: "Pick at least one." },
        {
          path: "name",
          code: "max_length",
          params: { max: 5 },
          message: "name must be at most 5 characters",
        },
      ],
    });
    expect(Object.keys(err.fieldErrors ?? {}).sort()).toEqual(["items", "name"]);
    expect(err.fieldErrors?.items).toBe("Pilih minimal satu.");
  });

  it("says a registered code to errorText callers too", async () => {
    const client = await freshClient();
    const { errorText, hasErrorText } = await import("@/lib/errorText");
    expect(hasErrorText("pick_one")).toBe(false);
    client.setServerRuleTexts([{ code: "pick_one", text: () => "Pilih minimal satu." }]);
    expect(hasErrorText("pick_one")).toBe(true);
    expect(errorText("pick_one", {}, "Pick at least one.")).toBe("Pilih minimal satu.");
    expect(errorText("unregistered", {}, "Original.")).toBe("Original.");
  });
});

describe("refusals worded by their stable code", () => {
  it("says a registered code in the product's words, read when asked, and anything else as it came", async () => {
    const client = await freshClient();
    let words = "Try a fresh code.";
    client.setRefusalTexts([{ code: "needs_fresh_code", text: () => words }]);
    expect(client.refusalText("needs_fresh_code")).toBe("Try a fresh code.");
    words = "Another sentence.";
    expect(client.refusalText("needs_fresh_code")).toBe("Another sentence.");
    expect(client.refusalText("other")).toBeUndefined();
    expect(client.refusalText(undefined)).toBeUndefined();

    const refused = await refusedWith(client, {
      error: { code: "needs_fresh_code", message: "the service's own sentence" },
    });
    expect(refused.code).toBe("needs_fresh_code");
    expect(refused.message).toBe("Another sentence.");
  });

  it("reads the code from the top of the body or from under error, a limit included", async () => {
    const client = await freshClient();
    for (const body of [{ code: "x_locked" }, { error: { code: "x_locked" } }]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => json(body, 429)),
      );
      const err = await client.api.post("api/v1/x").catch((e: unknown) => client.toApiError(e));
      expect(client.toApiError(err).code).toBe("x_locked");
    }
  });
});
