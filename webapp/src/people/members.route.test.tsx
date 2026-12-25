import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { queryClient } from "@/lib/query/queryClient";
import { buildRouter } from "@/router";
import { fakePeople, refusal } from "@/test/people";
import { TEAM_KEPT_KEY } from "./availability";
import { resetPeople, setPeople } from "./config";

/** The team screen's route: who gets it, and what its address carries. */
const isNotFound = (router: ReturnType<typeof buildRouter>) =>
  router.state.matches.some((m) => m._notFound || m.status === "notFound");

/** The search the route accepted, after its own validation. */
const searchOf = (router: ReturnType<typeof buildRouter>) => router.state.matches.at(-1)?.search;

async function load(path: string, can: (p: string) => boolean) {
  const ctx = { auth: { isAuthenticated: () => true, can } };
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createMemoryHistory({ initialEntries: [path] }) });
  await router.load();
  return router;
}

beforeEach(() => queryClient.removeQueries({ queryKey: TEAM_KEPT_KEY }));
afterEach(resetPeople);

describe("/settings/members", () => {
  it("opens for a caller who may read the team, with the tab and the invite dialog in the address", async () => {
    setPeople({ adapter: fakePeople().adapter });
    const router = await load("/settings/members?tab=invitations&invite=1", () => true);
    expect(isNotFound(router)).toBe(false);
    expect(router.state.location.pathname).toBe("/settings/members");
    expect(searchOf(router)).toEqual({ tab: "invitations", invite: 1 });
  });

  it("drops a tab or an invite flag it does not know", async () => {
    setPeople({ adapter: fakePeople().adapter });
    const router = await load("/settings/members?tab=elsewhere&invite=yes", () => true);
    expect(searchOf(router)).toEqual({});
  });

  it("is not found for a caller without the permission to read the team", async () => {
    setPeople({ adapter: fakePeople().adapter });
    const router = await load("/settings/members", (p) => p !== "team.members.view");
    expect(isNotFound(router)).toBe(true);
  });

  it("is not found where the backend keeps no team", async () => {
    const router = await load("/settings/members", () => true);
    expect(isNotFound(router)).toBe(true);
  });

  it("redirects legacy links to the app's team route before asking for members", async () => {
    const { adapter } = fakePeople();
    setPeople({ adapter, membersRedirectTo: "/" });
    const router = await load("/settings/members?tab=invitations#team", () => true);
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.search).toEqual({ tab: "invitations" });
    expect(router.state.location.hash).toBe("team");
    expect(adapter.members).not.toHaveBeenCalled();
  });

  it("keeps the team permission check on a redirected address", async () => {
    const { adapter } = fakePeople();
    setPeople({ adapter, membersRedirectTo: "/" });
    const router = await load("/settings/members", (p) => p !== "team.members.view");
    expect(isNotFound(router)).toBe(true);
    expect(adapter.members).not.toHaveBeenCalled();
  });
});

describe("/settings/members where the backend keeps no team", () => {
  it("goes to the home page, whatever the address carries", async () => {
    const people = fakePeople();
    people.adapter.members.mockRejectedValue(refusal(404, "not_found"));
    setPeople({ adapter: people.adapter });
    const router = await load("/settings/members?tab=invitations&invite=1", () => true);
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.search).toEqual({});
    expect(isNotFound(router)).toBe(false);
  });

  it("waits for the answer on a cold address instead of reading a guess", async () => {
    const people = fakePeople();
    let answer: (error: Error) => void = () => {};
    people.adapter.members.mockReturnValue(new Promise((_, reject) => (answer = reject)));
    setPeople({ adapter: people.adapter });
    let settled = false;
    const loading = load("/settings/members", () => true).then((router) => {
      settled = true;
      return router;
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(people.adapter.members).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    answer(refusal(404, "not_found"));
    const router = await loading;
    expect(router.state.location.pathname).toBe("/");
  });

  it("asks once: a second visit reads the kept answer", async () => {
    const people = fakePeople();
    people.adapter.members.mockRejectedValue(refusal(404, "not_found"));
    setPeople({ adapter: people.adapter });
    await load("/settings/members", () => true);
    await load("/settings/members", () => true);
    expect(people.adapter.members).toHaveBeenCalledTimes(1);
  });

  it("does not ask a caller who may not read the team", async () => {
    const people = fakePeople();
    setPeople({ adapter: people.adapter });
    const router = await load("/settings/members", (p) => p !== "team.members.view");
    expect(isNotFound(router)).toBe(true);
    expect(people.adapter.members).not.toHaveBeenCalled();
  });

  it.each([
    ["a server error", () => refusal(503, "unavailable")],
    ["an unreachable backend", () => refusal(0, "unreachable")],
  ])("keeps the screen on %s: only a 404 means no team", async (_name, failure) => {
    const people = fakePeople();
    people.adapter.members.mockRejectedValue(failure());
    setPeople({ adapter: people.adapter });
    const router = await load("/settings/members", () => true);
    expect(router.state.location.pathname).toBe("/settings/members");
    expect(queryClient.getQueryState(TEAM_KEPT_KEY)?.status).not.toBe("success");
  });
});
