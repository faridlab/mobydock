import type { QueryClient, UseQueryOptions } from "@tanstack/react-query";
import { api, toApiError } from "@/lib/api/client";
import { backendLacks, TEAM_FEATURE } from "@/lib/features";
import { queryClient } from "@/lib/query/queryClient";
import { peopleAdapter } from "./config";

/**
 * Whether the backend keeps a team to show. A build that has a team adapter can still run against a backend
 * installed without one (a single-store install), where the team API answers 404. The answer is asked once, kept
 * a while, and shared by everything that needs it: the team screen's route and a product's menu.
 *
 * A product that already knows the backend has no team (`setBackendFeatures`) is never asked: nothing is sent.
 *
 * Only a 404 says "no team". A network error or a server error says nothing, so it is never kept as an answer
 * and never read as "no team": the team screen is left to show its own error.
 */

export const TEAM_KEPT_KEY = ["people", "team-kept"] as const;
const KEPT = 5 * 60_000;

/** Ask the team API for its members; resolves true when it answers, false on a 404, and throws on anything else. */
export async function fetchTeamKept(): Promise<boolean> {
  const adapter = peopleAdapter();
  if (!adapter || backendLacks(TEAM_FEATURE)) return false;
  try {
    await adapter.members(api, { status: "active" });
    return true;
  } catch (error) {
    if (toApiError(error).status === 404) return false;
    throw error;
  }
}

/** The query that holds the answer; it stays in memory only, so a stale "no team" is never restored from the device. */
export const teamKeptQuery = (): UseQueryOptions<boolean> & { queryKey: typeof TEAM_KEPT_KEY } => ({
  queryKey: TEAM_KEPT_KEY,
  queryFn: fetchTeamKept,
  retry: false,
  staleTime: KEPT,
  meta: { persist: false },
});

/**
 * Whether the backend keeps a team, read now: true only once it has answered so. False until then (and the probe
 * starts), so an entry that depends on it never flashes in; it is re-read when the answer arrives.
 */
export function teamKept(client: QueryClient = queryClient): boolean {
  if (!client.getQueryState(TEAM_KEPT_KEY)) void client.prefetchQuery(teamKeptQuery());
  return client.getQueryData<boolean>(TEAM_KEPT_KEY) === true;
}

/**
 * Whether the backend keeps a team, waiting for the answer. For a guard that decides before a screen shows: a
 * cold address has no answer yet. Resolves false only for a 404; a failed probe resolves true, since nothing
 * was learned that justifies turning the person away.
 */
export async function ensureTeamKept(client: QueryClient = queryClient): Promise<boolean> {
  try {
    return await client.fetchQuery(teamKeptQuery());
  } catch {
    return true;
  }
}
