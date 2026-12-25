# Offline capability — overview

The skeleton ships **read-only offline support**: previously-loaded data stays
_viewable_ without a network, but every mutation is blocked offline. There is no
outbox, optimistic queue, or conflict resolution in the CRUD engine — that richer "offline-first
write" posture is a different phenotype (it belongs in the mobile app, not here). One narrow exception
is opt-in: a screen whose work is done in the field may keep its moves on the device and send them
later (`src/lib/offline/queue`, [reference/offline-queue](../../reference/offline-queue.md)); the engine
and every CRUD mutation stay read-only offline.

## Goal

- A page that was loaded online renders again offline (reload, flaky connection,
  airplane mode) from cached data — no blank screens, no bounce to login.
- Writes are clearly disabled offline and fail loudly (never a silent hang).
- Nothing sensitive leaks: tokens are never query data; a logout wipes the cache.

## The three pieces

1. **Query persistence → IndexedDB** (`src/lib/query/persister.ts`,
   `src/lib/query/queryClient.ts`). The TanStack Query cache is mirrored to
   IndexedDB via `PersistQueryClientProvider` (wired in `src/main.tsx`). Only
   settled-successful queries are persisted (`shouldDehydrateQuery`). `gcTime` is
   pinned to the persister's `maxAge` (24 h) so restored entries aren't
   garbage-collected on arrival. A build-stamped `CACHE_BUSTER` (`__BUILD_ID__`)
   drops the cache on every deploy/schema-regen, so stale entity shapes can never
   rehydrate into newer columns/forms.

   **What may stay on the device is a product's choice** (`src/lib/query/persister.ts`). The cache outlives the
   session, so a read whose disclosure harms the person it describes (pay, bank, tax, a buyer's name and address)
   should not reach it. Two seams, both honoured by the query cache **and** the undo journal (`isPersistable`):
   `PERSIST_DENYLIST` (roots to keep out; empty by default) and `setPersistAllowlist(roots)` (call once at startup:
   only those roots are kept, so a resource added later keeps nothing until it is named). Prefer the allowlist for a
   product that reads other people's records. Keyed by resource name, the root every CRUD read keys on.

2. **PWA app shell** (`vite-plugin-pwa` in `vite.config.ts`,
   `src/lib/offline/registerPwa.ts`). The service worker precaches the static
   assets so the app cold-starts offline. It caches **no** API responses — the
   persisted query cache is the single data cache, and the API is cross-origin
   anyway. Its one runtime route is page loads, network first: a host may write
   into the page what the build cannot know (the workspace's brand in the
   `app-brand` tag), and the precached build page would drop it. The last page
   the server sent opens offline, and a page never visited falls back to the
   precached one, so SPA deep links still resolve offline. `navigateFallback`
   is off and `directoryIndex` empty on purpose: either would answer page loads
   with the precached page first.

3. **Write guard + auth continuity**
   (`src/crud/hooks.ts`, `src/lib/offline/OfflineError.ts`,
   `src/auth/AuthProvider.tsx`, `src/auth/tokenStore.ts`).
   - Every mutation hook wraps its `mutationFn` in `online()`, which throws
     `OfflineError` when offline. `queryClient` sets `mutations.networkMode:
     "always"` so the guard actually runs (the v5 default would silently _pause_
     an offline mutation — an infinite spinner). The UI also disables save
     affordances offline (`ResourceFormPage`, inline `EditableCell`) as a
     courtesy, but the guard is the real safety net.
   - `tryRefresh()` returns a tri-state (`ok` / `invalid` / `network`). A
     **network** failure keeps the tokens and continues the session from a cached
     profile (`tokenStore.getCachedUser()`); only a server **rejection** ends it.
     On reconnect, `AuthProvider` re-validates the session (refresh + `/auth/me`)
     and ends it if the server now rejects.

## Connectivity state

`onlineManager` (TanStack) is the single source of online/offline truth.
`src/main.tsx` seeds it from `navigator.onLine` at startup (it otherwise only
flips on `online`/`offline` events, so a PWA cold-started offline would wrongly
report online). `src/lib/offline/useIsOnline.ts` exposes it to components;
`src/components/OfflineBanner.tsx` surfaces the state to the user.

## Verifying

`pnpm build && pnpm preview`, then in DevTools → Application toggle "Offline":
reload (the shell + last-seen data render), try a mutation (rejected with an
offline notice), then go back online (mutations work again). Logout clears the
IndexedDB `backbone.queryCache` entry.
