import { afterEach, describe, expect, it } from "vitest";
import { BaseCrudApiClient } from "@/generated/shared/crud/BaseCrudApiClient";
import { setHttpRequest } from "@/generated/shared/http";
import { toDisplayNumber } from "./aggregate";

/**
 * The aggregate call is generated, and its grammar has to agree exactly with
 * what the endpoint parses: `group_by`, `sum`, `avg`, `min`, `max`,
 * `group_limit`, with comma-separated column lists.
 *
 * These assertions run against the GENERATED client rather than a local copy of
 * the query builder, so a change in the generator that stops emitting the right
 * keys fails here, in the app that consumes it, rather than silently.
 *
 * The failure it guards against does not throw. An unrecognised query key is not
 * an error — the endpoint strips the six it owns and reads the rest as column
 * predicates, so a mistyped `groupBy` becomes a filter on a column called
 * `groupBy`, matches nothing, and returns an empty aggregate. A chart of zeroes
 * looks exactly like a quiet day.
 */

class TestClient extends BaseCrudApiClient<
  { id: string },
  { id: string },
  { id: string },
  unknown,
  Record<string, string>
> {
  protected readonly module = "billing";
  protected readonly collection = "sales_invoices";
}

let lastUrl = "";

function stubTransport(payload: unknown) {
  setHttpRequest(async (input: string) => {
    lastUrl = input;
    return new Response(JSON.stringify({ success: true, data: payload }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

/** The query string as a map, so assertions do not depend on key order. */
function queryOf(url: string): Record<string, string> {
  return Object.fromEntries(new URL(url, "http://x").searchParams.entries());
}

const empty = { groups: [], total: { key: null, count: 0 }, truncated: false };

afterEach(() => {
  lastUrl = "";
});

describe("the generated aggregate call", () => {
  it("hits /aggregate on the resource's own collection", async () => {
    stubTransport(empty);
    await new TestClient().aggregate({ groupBy: "status" });
    expect(lastUrl).toContain("/billing/sales_invoices/aggregate");
  });

  it("names the group column with the key the endpoint reads", async () => {
    stubTransport(empty);
    await new TestClient().aggregate({ groupBy: "status" });
    expect(queryOf(lastUrl)).toEqual({ group_by: "status" });
  });

  it("sends a reduction list comma-separated", async () => {
    stubTransport(empty);
    await new TestClient().aggregate({ sum: ["grand_total", "outstanding_amount"] });
    expect(queryOf(lastUrl).sum).toBe("grand_total,outstanding_amount");
  });

  it("carries every reduction the endpoint supports", async () => {
    stubTransport(empty);
    await new TestClient().aggregate({
      sum: ["a"],
      avg: ["b"],
      min: ["c"],
      max: ["d"],
      groupLimit: 50,
    });
    expect(queryOf(lastUrl)).toEqual({
      sum: "a",
      avg: "b",
      min: "c",
      max: "d",
      group_limit: "50",
    });
  });

  it("omits what was not asked for", async () => {
    // An empty list must not become `sum=`; the endpoint would read the empty
    // value as a reduction on a column with no name.
    stubTransport(empty);
    await new TestClient().aggregate({ sum: [] });
    expect(queryOf(lastUrl)).toEqual({});
  });

  it("carries the row filters alongside the aggregate's own grammar", async () => {
    // The two cannot collide — the endpoint strips its six keys before reading
    // the rest as predicates — but they do have to travel together, or a chart
    // counts rows its drill-through link would not show.
    stubTransport(empty);
    await new TestClient().aggregate({ groupBy: "status" }, { "status[in]": "draft,sent" });
    expect(queryOf(lastUrl)).toEqual({ group_by: "status", "status[in]": "draft,sent" });
  });

  it("returns an empty aggregate rather than throwing on a short envelope", async () => {
    stubTransport({});
    const res = await new TestClient().aggregate({ groupBy: "status" });
    expect(res).toEqual({ groups: [], total: { key: null, count: 0 }, truncated: false });
  });

  it("passes the truncation flag through, so a partial chart can say so", async () => {
    stubTransport({ groups: [], total: { key: null, count: 0 }, truncated: true });
    expect((await new TestClient().aggregate({ groupBy: "id" })).truncated).toBe(true);
  });
});

describe("the generated count call", () => {
  it("reads the enveloped response the server actually sends", async () => {
    // Exactly what backbone-core returns: ApiResponse::ok({ count }). Read with
    // `handle` instead of `handleEntity` this comes back undefined, which is
    // not an error anywhere — just a number that silently is not one. That was
    // the state of things until the generator was corrected, and it is why
    // nothing in the app had ever used `count()`.
    stubTransport({ count: 42 });
    expect(await new TestClient().count({ "status[eq]": "draft" })).toBe(42);
  });

  it("sends the filters it was given", async () => {
    stubTransport({ count: 0 });
    await new TestClient().count({ "status[eq]": "draft" });
    expect(queryOf(lastUrl)).toEqual({ "status[eq]": "draft" });
    expect(lastUrl).toContain("/sales_invoices/count");
  });
});

describe("reductions arrive as strings", () => {
  it("narrows one only for display", () => {
    expect(toDisplayNumber("96000.50")).toBe(96000.5);
    expect(toDisplayNumber("0")).toBe(0);
  });

  it("answers null rather than NaN for anything unusable", () => {
    // A group with no rows for the summed column returns null, and a caller
    // must render a dash — `NaN` on a money figure reads as a broken screen.
    expect(toDisplayNumber(null)).toBeNull();
    expect(toDisplayNumber(undefined)).toBeNull();
    expect(toDisplayNumber("")).toBeNull();
    expect(toDisplayNumber("not a number")).toBeNull();
  });

  it("keeps the precision the string carried, up to what a double holds", () => {
    expect(toDisplayNumber("1234567.89")).toBe(1234567.89);
  });
});
