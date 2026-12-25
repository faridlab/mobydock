import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n/core";
import { invitation, member, refusal } from "@/test/people";
import {
  abilitiesOf,
  codeOf,
  handoverCandidates,
  ordered,
  orderedMembers,
  peopleErrorText,
  resendWaitMinutes,
  seatsFull,
} from "./rules";

const ctx = {
  userId: "u-1",
  mayChange: true,
  mayRemove: true,
  grantableRoles: ["staff", "finance"],
};

describe("what may be done to a row of the team", () => {
  it("gives the owner's row no actions, whoever asks", () => {
    const owner = member({ userId: "u-9", isOwner: true, role: "owner" });
    expect(abilitiesOf(owner, ctx)).toEqual({ changeRole: false, remove: false, leave: false });
    // Even the owner looking at their own row cannot leave or change it.
    expect(abilitiesOf(owner, { ...ctx, userId: "u-9" })).toEqual({
      changeRole: false,
      remove: false,
      leave: false,
    });
  });

  it("offers a person's own row leaving, and nothing that edits themselves", () => {
    const me = member({ userId: "u-1", isOwner: false, role: "staff" });
    expect(abilitiesOf(me, ctx)).toEqual({ changeRole: false, remove: false, leave: true });
  });

  it("offers change and remove only for a role the caller may give", () => {
    const staff = member({ userId: "u-3", isOwner: false, role: "staff" });
    const admin = member({ userId: "u-2", isOwner: false, role: "admin" });
    expect(abilitiesOf(staff, ctx)).toMatchObject({ changeRole: true, remove: true });
    // An admin is above what this caller may give: no buttons that the service would refuse.
    expect(abilitiesOf(admin, ctx)).toMatchObject({ changeRole: false, remove: false });
  });

  it("lets a role no longer given be changed or taken away", () => {
    const cashier = member({ userId: "u-4", isOwner: false, role: "cashier" });
    expect(abilitiesOf(cashier, ctx)).toMatchObject({ changeRole: false, remove: false });
    expect(
      abilitiesOf(cashier, { ...ctx, manageableRoles: [...ctx.grantableRoles, "cashier"] }),
    ).toMatchObject({ changeRole: true, remove: true });
  });

  it("follows the permissions: no update, no change; no delete, no remove", () => {
    const staff = member({ userId: "u-3", isOwner: false, role: "staff" });
    expect(abilitiesOf(staff, { ...ctx, mayChange: false })).toMatchObject({
      changeRole: false,
      remove: true,
    });
    expect(abilitiesOf(staff, { ...ctx, mayRemove: false })).toMatchObject({
      changeRole: true,
      remove: false,
    });
    expect(abilitiesOf(staff, { ...ctx, grantableRoles: [] })).toMatchObject({
      changeRole: false,
      remove: false,
    });
  });
});

describe("the send-again cool-down", () => {
  const at = Date.parse("2026-11-24T08:00:00Z");
  it("counts whole minutes left and rounds up, never showing 0 while waiting", () => {
    const sent = { sentAt: "2026-11-24T08:00:00Z" };
    expect(resendWaitMinutes(sent, at + 60_000, 10)).toBe(9);
    expect(resendWaitMinutes(sent, at + 9 * 60_000 + 30_000, 10)).toBe(1);
  });
  it("is zero once the cool-down has passed, and for an invitation with no send time", () => {
    expect(resendWaitMinutes({ sentAt: "2026-11-24T08:00:00Z" }, at + 10 * 60_000, 10)).toBe(0);
    expect(resendWaitMinutes({ sentAt: null }, at, 10)).toBe(0);
  });
});

describe("seats and ordering", () => {
  it("is full only for a plan with a limit and none left", () => {
    expect(seatsFull({ limit: 2, used: 2, members: 1, pending: 1, remaining: 0 })).toBe(true);
    expect(seatsFull({ limit: 2, used: 1, members: 1, pending: 0, remaining: 1 })).toBe(false);
    expect(seatsFull({ limit: null, used: 9, members: 9, pending: 0, remaining: null })).toBe(
      false,
    );
    expect(seatsFull(null)).toBe(false);
  });

  it("lists waiting invitations before expired ones, newest first", () => {
    const rows = ordered([
      invitation({ id: "old", state: "expired", sentAt: "2026-11-01T00:00:00Z" }),
      invitation({ id: "a", sentAt: "2026-11-20T00:00:00Z" }),
      invitation({ id: "b", sentAt: "2026-11-23T00:00:00Z" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["b", "a", "old"]);
  });
});

describe("the order of the team", () => {
  it("puts the owner first and keeps everyone else in the service's order", () => {
    const rows = orderedMembers([
      member({ id: "a", userId: "a", isOwner: false }),
      member({ id: "b", userId: "b", isOwner: false }),
      member({ id: "o", userId: "o", isOwner: true }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["o", "a", "b"]);
  });
});

describe("a refusal in the screen's words", () => {
  it("words each code the team API refuses with, and reads the code off the error", () => {
    const e = refusal(403, "role_not_grantable", "You may not give or manage this role.");
    expect(codeOf(e)).toBe("role_not_grantable");
    expect(peopleErrorText(e, t)).toBe("You may not give or change that role.");
    expect(peopleErrorText(refusal(422, "owner_immutable"), t)).toBe(
      "The owner cannot be changed, removed or leave.",
    );
    expect(peopleErrorText(refusal(429, "invitation_throttled"), t)).toContain(
      "Try again in a few minutes",
    );
  });

  it("falls back to the status for an unnamed 429 or 403, and to the service's sentence otherwise", () => {
    expect(peopleErrorText(refusal(429, "x"), t)).toBe(
      "Too many tries. Wait a minute and try again.",
    );
    expect(peopleErrorText(refusal(403, "x"), t)).toBe("You may not do that.");
    expect(peopleErrorText(refusal(500, "server_error", "Boom"), t)).toBe("Boom");
  });
});

describe("handoverCandidates", () => {
  const team = [
    member(),
    member({ id: "m-2", userId: "u-2", role: "admin", isOwner: false }),
    member({ id: "m-3", userId: "u-3", role: "staff", isOwner: false }),
    member({ id: "m-4", userId: "u-4", role: "second_owner", isOwner: false }),
    member({ id: "m-5", userId: "u-5", role: "admin", isOwner: false, status: "suspended" }),
  ];

  it("leaves out the owner, the caller, inactive members and the roles the product keeps out", () => {
    const ids = handoverCandidates(team, "u-1", ["second_owner"]).map((m) => m.userId);
    expect(ids).toEqual(["u-2", "u-3"]);
  });

  it("keeps every other active member when no role is kept out, and never offers the caller", () => {
    expect(handoverCandidates(team, "u-2").map((m) => m.userId)).toEqual(["u-3", "u-4"]);
  });
});
