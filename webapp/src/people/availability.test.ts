import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setBackendFeatures } from "@/lib/features";
import { fakePeople, refusal } from "@/test/people";
import { ensureTeamKept, TEAM_KEPT_KEY, teamKept } from "./availability";
import { resetPeople, setPeople } from "./config";

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
});
afterEach(() => {
  resetPeople();
  setBackendFeatures(null);
});

describe("teamKept", () => {
  it("is false until the backend has answered, then true when it keeps a team", async () => {
    const people = fakePeople();
    setPeople({ adapter: people.adapter });
    expect(teamKept(client)).toBe(false);
    await client.getQueryCache().find({ queryKey: TEAM_KEPT_KEY })?.promise;
    expect(teamKept(client)).toBe(true);
    expect(people.adapter.members).toHaveBeenCalledTimes(1);
  });

  it("stays false after a 404 and after a failure, and sends the probe once while it is kept", async () => {
    const people = fakePeople();
    people.adapter.members.mockRejectedValue(refusal(404, "not_found"));
    setPeople({ adapter: people.adapter });
    teamKept(client);
    await client.getQueryCache().find({ queryKey: TEAM_KEPT_KEY })?.promise;
    expect(teamKept(client)).toBe(false);
    expect(people.adapter.members).toHaveBeenCalledTimes(1);
  });
});

describe("a backend known to have no team", () => {
  it("is never asked: teamKept stays false and nothing is sent", async () => {
    const people = fakePeople();
    setPeople({ adapter: people.adapter });
    setBackendFeatures((feature) => (feature === "team" ? false : undefined));
    teamKept(client);
    await client.getQueryCache().find({ queryKey: TEAM_KEPT_KEY })?.promise;
    expect(teamKept(client)).toBe(false);
    expect(people.adapter.members).not.toHaveBeenCalled();
  });

  it("is still asked when the reader does not know, or says the team is there", async () => {
    const people = fakePeople();
    setPeople({ adapter: people.adapter });
    setBackendFeatures(() => undefined);
    expect(await ensureTeamKept(client)).toBe(true);
    client.clear();
    setBackendFeatures(() => true);
    expect(await ensureTeamKept(client)).toBe(true);
    expect(people.adapter.members).toHaveBeenCalledTimes(2);
  });

  it("makes ensureTeamKept resolve false without a request", async () => {
    const people = fakePeople();
    setPeople({ adapter: people.adapter });
    setBackendFeatures(() => false);
    expect(await ensureTeamKept(client)).toBe(false);
    expect(people.adapter.members).not.toHaveBeenCalled();
  });
});

describe("ensureTeamKept", () => {
  it("is false for a 404 and true for a failure that says nothing about the team", async () => {
    const people = fakePeople();
    setPeople({ adapter: people.adapter });
    people.adapter.members.mockRejectedValueOnce(refusal(404, "not_found"));
    expect(await ensureTeamKept(client)).toBe(false);
    client.clear();
    people.adapter.members.mockRejectedValueOnce(refusal(500, "boom"));
    expect(await ensureTeamKept(client)).toBe(true);
    expect(client.getQueryData(TEAM_KEPT_KEY)).toBeUndefined();
  });

  it("is false where the build has no team API", async () => {
    expect(await ensureTeamKept(client)).toBe(false);
  });
});
