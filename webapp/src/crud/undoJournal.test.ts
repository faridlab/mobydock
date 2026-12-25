import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useActingOrg } from "@/auth/actingOrg";
import { tokenStore } from "@/auth/tokenStore";
import { PERSIST_DENYLIST, setPersistAllowlist } from "@/lib/query/persister";
import {
  changeSetOf,
  isLive,
  isRevertible,
  journalOwner,
  livingEntriesFor,
  planRevert,
  sameValue,
  UNDO_WINDOW_MS,
  type UndoEntry,
  useUndoJournal,
} from "./undoJournal";

const entry = (over: Partial<UndoEntry> = {}): UndoEntry => ({
  id: "e1",
  resource: "subdistrict",
  recordId: "rec-1",
  changes: { country_id: { before: "id-indonesia", after: "id-malaysia" } },
  at: 1_000_000,
  owner: journalOwner(),
  ...over,
});

describe("sameValue", () => {
  it("reads the empty forms of a cleared field as one value", () => {
    // A form clears to "", the engine clears to null, and the API answers with
    // null or omits the key. All four are the same fact: nothing is selected.
    for (const a of [null, undefined, ""]) {
      for (const b of [null, undefined, ""]) expect(sameValue(a, b)).toBe(true);
    }
    expect(sameValue("", "x")).toBe(false);
    expect(sameValue(null, 0)).toBe(false);
  });

  it("reads a number and its re-formatted self as one value", () => {
    // Money and quantities come back from the server with the scale the column
    // has, not the scale they were typed at.
    expect(sameValue(1200, "1200.00")).toBe(true);
    expect(sameValue("0.5", 0.5)).toBe(true);
    expect(sameValue(1200, 1201)).toBe(false);
  });

  it("compares scalars as text and objects by shape", () => {
    expect(sameValue(true, "true")).toBe(true);
    expect(sameValue("abc", "abc")).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1 })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe("isLive", () => {
  it("holds an entry for the window and not a moment longer", () => {
    const e = entry();
    expect(isLive(e, e.at)).toBe(true);
    expect(isLive(e, e.at + UNDO_WINDOW_MS - 1)).toBe(true);
    expect(isLive(e, e.at + UNDO_WINDOW_MS)).toBe(false);
  });
});

describe("planRevert", () => {
  it("restores the previous value when the field still holds what the edit set", () => {
    const plan = planRevert(entry(), { country_id: "id-malaysia" });
    expect(plan.moved).toEqual([]);
    expect(plan.restore).toEqual({ country_id: "id-indonesia" });
  });

  it("reports a field that someone has written since", () => {
    // The whole point of the hour: within it, this is still unlikely; the check
    // is what makes it safe rather than the clock.
    const plan = planRevert(entry(), { country_id: "id-singapore" });
    expect(plan.moved).toEqual(["country_id"]);
  });

  it("reports the whole edit as moved when any one of its fields moved", () => {
    // A cascade writes the parent and the descendants it orphaned as one act.
    // Restoring the country while leaving someone else's newly chosen city is
    // exactly the mismatched record the cascade exists to prevent, so the caller
    // is given every field and refuses the entry entire.
    const cascade = entry({
      changes: {
        country_id: { before: "id-indonesia", after: "id-malaysia" },
        province_id: { before: "id-sumbar", after: null },
      },
    });
    const plan = planRevert(cascade, { country_id: "id-malaysia", province_id: "id-johor" });
    expect(plan.moved).toEqual(["province_id"]);
    expect(plan.restore).toEqual({ country_id: "id-indonesia", province_id: "id-sumbar" });
  });

  it("treats a field the record no longer returns as moved", () => {
    expect(planRevert(entry(), {}).moved).toEqual(["country_id"]);
  });
});

describe("changeSetOf", () => {
  it("keeps only what actually changed", () => {
    // A dirty field is not a changed field: typing a value and putting it back
    // marks it dirty, and an undo offered for it would do nothing.
    const set = changeSetOf(
      { name: "Abai Siat", postal_code: "27681" },
      { name: "Abai Siat", postal_code: "27682" },
    );
    expect(Object.keys(set)).toEqual(["postal_code"]);
    expect(set.postal_code).toEqual({ before: "27681", after: "27682" });
  });

  it("records a field the record did not have before as previously empty", () => {
    expect(changeSetOf({}, { postal_code: "27681" })).toEqual({
      postal_code: { before: null, after: "27681" },
    });
  });
});

describe("the journal store", () => {
  beforeEach(() => {
    useUndoJournal.setState({ entries: [] });
  });

  it("records a write and hands back the entry to undo", () => {
    const stored = useUndoJournal.getState().remember(
      {
        resource: "subdistrict",
        recordId: "rec-1",
        changes: { name: { before: "a", after: "b" } },
      },
      { now: 5_000 },
    );
    expect(stored?.at).toBe(5_000);
    expect(useUndoJournal.getState().entries).toHaveLength(1);
  });

  it("declines an edit whose previous state the record cannot be saved in", () => {
    // The record was already missing a required value; filling it is not an act
    // that can be taken back, because "back" is the null the schema forbids. An
    // undo offered here could only ever fail, so none is offered.
    const stored = useUndoJournal.getState().remember(
      {
        resource: "subdistrict",
        recordId: "rec-1",
        changes: { city_id: { before: null, after: "id-city" } },
      },
      { required: new Set(["city_id"]) },
    );
    expect(stored).toBeUndefined();
    expect(useUndoJournal.getState().entries).toHaveLength(0);
  });

  it("keeps an edit that emptied an optional field", () => {
    const stored = useUndoJournal.getState().remember(
      {
        resource: "party-address",
        recordId: "rec-1",
        changes: { city_id: { before: null, after: "id-city" } },
      },
      { required: new Set(["line1"]) },
    );
    expect(stored).toBeDefined();
  });

  it("records nothing when the write changed nothing", () => {
    const stored = useUndoJournal
      .getState()
      .remember({ resource: "x", recordId: "r", changes: {} });
    expect(stored).toBeUndefined();
    expect(useUndoJournal.getState().entries).toHaveLength(0);
  });

  it("drops entries past the window as it records new ones", () => {
    const j = useUndoJournal.getState();
    j.remember(
      { resource: "x", recordId: "old", changes: { a: { before: 1, after: 2 } } },
      {
        now: 0,
      },
    );
    j.remember(
      { resource: "x", recordId: "new", changes: { a: { before: 1, after: 2 } } },
      { now: UNDO_WINDOW_MS + 1 },
    );
    expect(useUndoJournal.getState().entries.map((e) => e.recordId)).toEqual(["new"]);
  });

  it("forgets one entry, leaving the rest", () => {
    const j = useUndoJournal.getState();
    const a = j.remember({
      resource: "x",
      recordId: "r1",
      changes: { a: { before: 1, after: 2 } },
    });
    j.remember({ resource: "x", recordId: "r2", changes: { a: { before: 1, after: 2 } } });
    useUndoJournal.getState().forget(a?.id as string);
    expect(useUndoJournal.getState().entries.map((e) => e.recordId)).toEqual(["r2"]);
  });
});

describe("livingEntriesFor", () => {
  const mk = (over: Partial<UndoEntry>) => entry(over);

  it("selects one record's live entries, newest first", () => {
    const now = 1_000_000;
    const all = [
      mk({ id: "a", at: now - 10 }),
      mk({ id: "b", at: now - 5 }),
      mk({ id: "other-record", recordId: "rec-2", at: now }),
      mk({ id: "other-resource", resource: "city", at: now }),
      mk({ id: "stale", at: now - UNDO_WINDOW_MS }),
    ];
    expect(livingEntriesFor(all, "subdistrict", "rec-1", now).map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("returns one stable empty list when a record has no history", () => {
    // A fresh array per read would make the panel's selector look changed on
    // every render and loop until React gives up.
    const now = 1_000_000;
    const first = livingEntriesFor([], "subdistrict", "rec-1", now);
    expect(first).toHaveLength(0);
    expect(livingEntriesFor([mk({ recordId: "rec-9" })], "subdistrict", "rec-1", now)).toBe(first);
  });
});

describe("isRevertible", () => {
  it("is false only when a required field had nothing to go back to", () => {
    const required = new Set(["city_id"]);
    expect(isRevertible({ city_id: { before: null, after: "x" } }, required)).toBe(false);
    expect(isRevertible({ city_id: { before: "was", after: "x" } }, required)).toBe(true);
    // Optional field, empty before: putting the empty back is a legal write.
    expect(isRevertible({ note: { before: "", after: "x" } }, required)).toBe(true);
    // Nothing declared required — nothing to protect against.
    expect(isRevertible({ city_id: { before: null, after: "x" } }, new Set())).toBe(true);
    expect(isRevertible({ city_id: { before: null, after: "x" } })).toBe(true);
  });

  it("judges the edit as a whole, the way a revert applies it", () => {
    // One unwritable field makes the whole edit unundoable: a cascade goes back
    // together or not at all.
    expect(
      isRevertible(
        {
          province_id: { before: "was", after: "now" },
          city_id: { before: null, after: "filled" },
        },
        new Set(["province_id", "city_id"]),
      ),
    ).toBe(false);
  });
});

describe("whose journal it is", () => {
  // biome-ignore lint/suspicious/noExplicitAny: minimal CurrentUser shape for the test
  const signIn = (id: string) => tokenStore.setCachedUser({ id, permissions: new Set() } as any);
  const edit = (resource = "subdistrict") =>
    useUndoJournal.getState().remember({
      resource,
      recordId: "rec-1",
      changes: { name: { before: "a", after: "b" } },
    });
  const visible = () =>
    livingEntriesFor(useUndoJournal.getState().entries, "subdistrict", "rec-1", Date.now());

  beforeEach(() => {
    useUndoJournal.setState({ entries: [] });
    signIn("u1");
    useActingOrg.getState().setOrgId("org-a");
  });

  afterEach(() => {
    tokenStore.clear();
    useActingOrg.getState().setOrgId("");
    localStorage.clear();
  });

  it("shows an edit to the person who made it, for the company they made it in", () => {
    edit();
    expect(visible()).toHaveLength(1);
  });

  it("does not show one person's edits to the next person on the same browser", () => {
    // The journal survives a reload in localStorage, so it outlives the session
    // that wrote it; the values it holds are the record as the writer saw it.
    edit();
    signIn("u2");
    expect(visible()).toHaveLength(0);
  });

  it("does not show an edit made for another company", () => {
    edit();
    useActingOrg.getState().setOrgId("org-b");
    expect(visible()).toHaveLength(0);
  });

  it("empties on clear, in storage as well as in memory", () => {
    edit();
    useUndoJournal.getState().clear();
    expect(useUndoJournal.getState().entries).toHaveLength(0);
    expect(localStorage.getItem("bb-undo-journal") ?? "").not.toContain("rec-1");
  });

  // Which resources are kept off the device is a product's own list (the persist policy), so a case that names its
  // resources lives in the product's repo. What the journal does with such a list is the next describe block.
});

describe("the journal and what may stay on the device", () => {
  const write = (resource: string) => ({
    resource,
    recordId: "rec-1",
    changes: { name: { before: "a", after: "b" } },
  });

  afterEach(() => {
    setPersistAllowlist(null);
    PERSIST_DENYLIST.clear();
    useUndoJournal.getState().clear();
  });

  it("records a write of a resource that may be kept, and none of one that may not", () => {
    const journal = useUndoJournal.getState();
    PERSIST_DENYLIST.add("payment");
    expect(journal.remember(write("payment"))).toBeUndefined();
    expect(journal.remember(write("category"))).toBeDefined();
  });

  it("records only allowlisted resources once the product names them", () => {
    const journal = useUndoJournal.getState();
    setPersistAllowlist(["category"]);
    expect(journal.remember(write("order"))).toBeUndefined();
    expect(journal.remember(write("category"))).toBeDefined();
    expect(useUndoJournal.getState().entries).toHaveLength(1);
  });
});
