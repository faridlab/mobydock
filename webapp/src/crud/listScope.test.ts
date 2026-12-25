import { describe, expect, it } from "vitest";
import { valueLabel } from "@/lib/valueLabel";
import { ticket } from "@/test/fixtures";
import { listScope } from "./listScope";

const states = (...values: string[]) => values.map((v) => ({ value: v, label: valueLabel(v) }));

describe("a list's scope, read from its status counts", () => {
  it("names where work waits and the move that clears it", () => {
    // The tickets on the bench.
    const counts: Record<string, number> = {
      draft: 450,
      submitted: 1780,
      approved: 6048,
      posted: 0,
      done: 2,
      refused: 435,
    };
    const scope = listScope(
      ticket,
      states("draft", "submitted", "approved", "posted", "done", "refused"),
      (v) => counts[v],
      8715,
    );
    expect(scope?.underWay.map((s) => [s.value, s.count])).toEqual([
      ["submitted", 1780],
      ["approved", 6048],
    ]);
    // Approving applies to some rows of its state only, so it is not the list's move; posting is.
    expect(scope?.next).toMatchObject({ state: { value: "approved" }, action: "Post" });
    expect(scope?.empty).toEqual(["Posted"]);
    expect(scope?.allIn).toBeUndefined();
  });

  it("says when every row is in one state, and names no work for a resource with no lifecycle", () => {
    const scope = listScope(
      { lifecycle: undefined, actions: undefined },
      states("draft", "posted", "voided"),
      (v) => (v === "posted" ? 12 : 0),
      12,
    );
    expect(scope?.allIn?.value).toBe("posted");
    expect(scope?.underWay).toEqual([]);
    expect(scope?.next).toBeUndefined();
  });

  it("waits for every count before it says anything", () => {
    const scope = listScope(ticket, states("draft", "submitted"), (v) =>
      v === "draft" ? 3 : undefined,
    );
    expect(scope).toBeUndefined();
  });
});
