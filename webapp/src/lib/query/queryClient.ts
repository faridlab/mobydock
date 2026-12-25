import { QueryClient } from "@tanstack/react-query";
import { toApiError } from "@/lib/api/client";
import { CACHE_MAX_AGE } from "@/lib/query/persister";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // 30s — admin data doesn't need to be realtime
      // Keep stale data in memory as long as the persisted cache lives: the
      // cache is persisted to IndexedDB (lib/query/persister.ts) and gcTime
      // must be ≥ the persister's maxAge or restored entries would be
      // garbage-collected immediately — derived, so it can't drift. Online
      // freshness is unchanged — staleTime still drives refetching.
      gcTime: CACHE_MAX_AGE,
      retry: (failureCount, error) => {
        const status = toApiError(error).status;
        // Don't retry on client errors (4xx) — it's pointless.
        if (status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
    // networkMode "always": offline mutations must REJECT (the crud hooks'
    // `online()` guard throws OfflineError) instead of the default "online"
    // behavior of pausing silently — which looks like an infinite spinner.
    mutations: { retry: 0, networkMode: "always" },
  },
});

/**
 * Centralized query key factory.
 *
 * Rule: EVERY feature registers its keys here. Don't scatter raw key arrays
 * across components — that's the most common source of invalidation bugs.
 *
 * The hierarchical pattern makes cascading invalidation easy:
 *   queryClient.invalidateQueries({ queryKey: qk.user.all })
 *   -> invalidates the User list & detail at once.
 */
export const qk = {
  user: {
    all: ["user"] as const,
    list: (params: object) => ["user", "list", params] as const,
    detail: (id: string) => ["user", "detail", id] as const,
  },
  // Add other features following the same pattern.
} as const;
