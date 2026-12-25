import { afterEach, describe, expect, it } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { bulkActionsOf } from "./bulkActions";
import { listScope } from "./listScope";
import { actionOffers, availableActions, listActions, permitted } from "./recordActions";
import type { AnyResourceDescriptor, RecordAction } from "./types";

afterEach(() => setCallerGrants(null));

const holding = (...permissions: string[]) =>
  setCallerGrants({ roles: ["staff"], permissions: new Set(permissions) });

const move = (id: string, extra: Partial<RecordAction> = {}): RecordAction => ({
  id,
  label: id,
  role: "forward",
  from: ["new"],
  verb: { path: () => `x/${id}` },
  bulk: true,
  ...extra,
});

const parcels = (actions: RecordAction[]) =>
  ({
    name: "parcel",
    label: { singular: "Parcel", plural: "Parcels" },
    lifecycle: { field: "status", states: ["new", "packed", "sent"] },
    actions,
  }) as unknown as AnyResourceDescriptor;

const row = { id: "p1", status: "new" };
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("a move that names a permission", () => {
  const d = parcels([
    move("pack", { permission: "parcel:pack" }),
    move("note"), // names none: open to anyone who reaches the record
  ]);

  it("is offered to a caller who holds it, beside the moves that name none", () => {
    holding("parcel:pack");
    expect(ids(availableActions(d, row))).toEqual(["pack", "note"]);
  });

  it("is out of sight for a caller who does not hold it, and the open move stays", () => {
    holding("parcel:read");
    expect(ids(availableActions(d, row))).toEqual(["note"]);
    // Not a move waiting for a state either: nothing to read as "opens later".
    expect(ids(actionOffers(d, row).map((o) => o.action))).toEqual(["note"]);
    expect(permitted({ permission: "parcel:pack" })).toBe(false);
    expect(permitted({})).toBe(true);
  });

  it("is out of sight without a session, and a wildcard grant opens it", () => {
    expect(ids(availableActions(d, row))).toEqual(["note"]);
    holding("parcel:*");
    expect(ids(availableActions(d, row))).toEqual(["pack", "note"]);
  });

  it("is not a list row's next move for a caller who may not make it", () => {
    holding();
    expect(ids(listActions(d.actions))).toEqual(["note"]);
    holding("parcel:pack");
    expect(ids(listActions(d.actions))).toEqual(["pack", "note"]);
  });

  it("is not offered by the selection bar, whether it is a bulk move of its own or a record action opted in", () => {
    const own = {
      id: "own",
      label: "Own",
      permission: "parcel:own",
      each: { path: () => "o" },
    };
    const withBulk = { ...d, bulkActions: [own] } as unknown as AnyResourceDescriptor;
    holding();
    expect(ids(bulkActionsOf(withBulk))).toEqual(["note"]);
    holding("parcel:pack", "parcel:own");
    expect(ids(bulkActionsOf(withBulk))).toEqual(["own", "pack", "note"]);
  });

  it("carries the permission of a record action that opted into the bar", () => {
    holding("parcel:pack");
    const moves = bulkActionsOf(d);
    expect(moves.find((m) => m.id === "pack")?.permission).toBe("parcel:pack");
  });
});

describe("a list's next move for a state", () => {
  const d = parcels([
    {
      id: "pack",
      label: "Pack",
      from: ["packed"],
      permission: "parcel:pack",
      verb: { path: () => "p" },
    },
  ]);
  const states = ["new", "packed", "sent"].map((value) => ({ value, label: value }));
  const counts: Record<string, number> = { new: 1, packed: 4, sent: 1 };

  it("names the move only to a caller who may make it", () => {
    holding("parcel:pack");
    expect(listScope(d, states, (v) => counts[v], 6)?.next?.action).toBe("Pack");
    holding();
    expect(listScope(d, states, (v) => counts[v], 6)?.next).toBeUndefined();
  });
});
