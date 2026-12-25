import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import type { Query } from "@tanstack/react-query";
import { del, get, set } from "idb-keyval";

/**
 * Persist the TanStack Query cache to IndexedDB so previously-loaded data is
 * viewable offline (incl. after a full browser restart — the PWA shell serves
 * the app, this persister serves the data). The offline posture is READ-ONLY;
 * see docs/plan/offline-capability/00-overview.md.
 *
 * idb-keyval over localStorage: async (off the main thread) and not bound by
 * the ~5 MB localStorage quota — hundreds of entities' list pages live here.
 */

/** How long restored entries stay usable. Must be ≤ queries.gcTime
 *  (queryClient.ts) or restored data would be garbage-collected immediately —
 *  pinned by persister.test.ts. */
export const CACHE_MAX_AGE = 1000 * 60 * 60 * 24; // 24h

/**
 * Cache buster: changes on every build, so every deploy — including any schema
 * regen — drops the persisted cache. Stale entity shapes (renamed/removed
 * fields) can therefore never rehydrate into newer columns/forms. Trade-off:
 * each deploy cold-starts the offline cache. The `typeof` guard covers vitest,
 * where vite `define` constants don't exist.
 */
export const CACHE_BUSTER = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "test";

/**
 * Query-key roots that must never reach IndexedDB. Empty in the skeleton — the
 * seam exists so a product can keep reads whose disclosure harms the person they
 * describe (pay, bank, tax) in memory only. The persisted cache outlives the
 * session on the device, so a sign-out on a shared machine leaves the next
 * person a file to read. Keyed by resource name, the root every CRUD read keys on.
 */
export const PERSIST_DENYLIST = new Set<string>([]);

/**
 * The other way round: when a product names the roots worth keeping, ONLY those are kept. A denylist forgets the
 * next resource a product adds; an allowlist keeps nothing until someone decides it is safe. `null` (the default)
 * means every root is kept except the denylisted ones.
 */
let allowlist: ReadonlySet<string> | null = null;

/** Keep only these roots on the device (the query cache and the undo journal), or `null` to lift the limit. */
export function setPersistAllowlist(roots: Iterable<string> | null): void {
  allowlist = roots === null ? null : new Set(roots);
}

/**
 * May a read or a write of this resource be kept on the device? The one question both the persisted query cache and
 * the undo journal ask: not on the denylist, and, when the product gave an allowlist, on it.
 */
export function isPersistable(root: string): boolean {
  if (PERSIST_DENYLIST.has(root)) return false;
  return allowlist === null || allowlist.has(root);
}

/** Persist only settled-successful data; never errors/pending, never roots that may not be kept
 *  (`isPersistable`), and never a query that says `meta: { persist: false }` (a read of people's addresses,
 *  which a screen keeps in memory only). Tokens are not query data (in-memory + localStorage), so no token
 *  ever enters this cache. */
export function shouldDehydrateQuery(q: Query): boolean {
  if (q.state.status !== "success") return false;
  if (q.meta?.persist === false) return false;
  return isPersistable(String(q.queryKey[0] ?? ""));
}

/**
 * idb-keyval behind a guard. Where IndexedDB is missing or blocked (site
 * storage disabled, some private windows, jsdom) every idb-keyval call throws,
 * and the persister's callers do not catch: a sign-out removes the persisted
 * copy with `void`, so an unguarded `del` is an unhandled rejection on every
 * sign-out. Blocked storage means an in-memory cache only — reads find nothing,
 * writes and deletes do nothing, and nothing rejects.
 */
export const idbStorage = {
  async getItem(key: string): Promise<string | undefined> {
    try {
      return await get<string>(key);
    } catch {
      return undefined;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      await set(key, value);
    } catch {
      /* blocked or over quota: this session's cache stays in memory */
    }
  },
  async removeItem(key: string): Promise<void> {
    try {
      await del(key);
    } catch {
      /* blocked: nothing was persisted to remove */
    }
  },
};

/** The IndexedDB key the running app persists under. */
let activeKey = "backbone.queryCache";

/**
 * Drop the persisted cache outright, e.g. when the acting scope changes and the
 * persisted pages belong to the previous one. removeItem on the persister key is
 * exactly the restore path in reverse. With blocked storage the in-memory clear
 * already ran, and the next successful persist overwrites whatever survives.
 */
export function purgePersistedCache(): Promise<void> {
  return idbStorage.removeItem(activeKey);
}

/** A persister under an app's own key, which also becomes the key a purge clears.
 *  Apps that share an origin each keep their cache under their own key. */
export function createQueryPersister(key: string) {
  activeKey = key;
  return createAsyncStoragePersister({ storage: idbStorage, key });
}

export const queryPersister = createAsyncStoragePersister({
  storage: idbStorage,
  key: activeKey,
});
