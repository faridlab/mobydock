import { afterEach, describe, expect, it } from "vitest";
import { type PeopleAdapter, peopleOffers } from "@/lib/api/adapters/types";
import {
  acceptingPeopleAdapter,
  inviteRoles,
  orderRoles,
  peopleAdapter,
  resetPeople,
  setPeople,
} from "./config";

afterEach(() => resetPeople());

describe("the roles an invitation may offer", () => {
  it("offers every role the caller may give when the product hides none", () => {
    expect(inviteRoles(["admin", "staff"])).toEqual(["admin", "staff"]);
  });

  it("drops the hidden roles and keeps the order of the rest", () => {
    setPeople({ hiddenInviteRoles: ["staff", "unknown"] });
    expect(inviteRoles(["admin", "staff", "finance"])).toEqual(["admin", "finance"]);
  });

  it("returns to offering every role after a reset", () => {
    setPeople({ hiddenInviteRoles: ["admin"] });
    resetPeople();
    expect(inviteRoles(["admin"])).toEqual(["admin"]);
  });
});

describe("the order roles are offered in", () => {
  const named = (...keys: string[]) => keys.map((key) => ({ key, label: key }));

  it("follows the product's list, not the order the service sent", () => {
    setPeople({ roles: named("owner", "second_owner", "admin", "staff") });
    expect(orderRoles(["admin", "staff", "second_owner"])).toEqual([
      "second_owner",
      "admin",
      "staff",
    ]);
  });

  it("puts roles the product does not name last, in the order they came", () => {
    setPeople({ roles: named("admin", "staff") });
    expect(orderRoles(["zeta", "staff", "alpha", "admin"])).toEqual([
      "admin",
      "staff",
      "zeta",
      "alpha",
    ]);
  });

  it("leaves the order alone when the product names no roles", () => {
    expect(orderRoles(["staff", "admin"])).toEqual(["staff", "admin"]);
  });

  it("does not change the list it is given", () => {
    setPeople({ roles: named("admin", "staff") });
    const given = ["staff", "admin"];
    orderRoles(given);
    expect(given).toEqual(["staff", "admin"]);
  });
});

describe("a team API given on any flavour", () => {
  const minimal: PeopleAdapter = {
    name: "minimal",
    permissions: {
      viewMembers: "team:read",
      changeMember: "team:update",
      removeMember: "team:delete",
      viewInvitations: "invitation:read",
      invite: "invitation:create",
      revokeInvitation: "invitation:delete",
    },
    members: async () => ({ members: [], seats: null, grantableRoles: [], total: 0 }),
    changeRole: async () => {
      throw new Error("not called");
    },
  };

  it("is the one the product gives, whatever the build's flavour", () => {
    setPeople({ adapter: minimal });
    expect(peopleAdapter()).toBe(minimal);
  });

  it("says which calls it offers, and offers the accept page only with both of its calls", () => {
    expect(peopleOffers(minimal, "changeRole")).toBe(true);
    expect(peopleOffers(minimal, "invite")).toBe(false);
    expect(peopleOffers(undefined, "changeRole")).toBe(false);
    setPeople({ adapter: minimal });
    expect(acceptingPeopleAdapter()).toBeUndefined();
    const accepting = { ...minimal, preview: async () => ({}) as never };
    expect(peopleOffers(accepting, "accept")).toBe(false);
    setPeople({ adapter: { ...accepting, accept: async () => ({}) as never } });
    expect(acceptingPeopleAdapter()).toBeDefined();
  });
});
