import { createStore, del, entries, set, type UseStore } from "idb-keyval";
import type { QueuedEntry, QueueStorage } from "./types";

/**
 * The queue on the device: one IndexedDB store of its own (never the query cache's, which a sign-out clears), one record
 * per move under its id. IndexedDB keeps files as they are, so a photo waits without being turned into text.
 *
 * Where IndexedDB is missing or blocked these reject: a move that cannot be kept must not look as if it were.
 */
export function idbQueueStorage(dbName = "backbone-offline-queue"): QueueStorage {
  let store: UseStore | undefined;
  const open = (): UseStore => {
    store ??= createStore(dbName, "entries");
    return store;
  };
  return {
    async all() {
      const rows = await entries<string, QueuedEntry>(open());
      return rows.map(([, entry]) => entry);
    },
    async put(entry) {
      await set(entry.id, entry, open());
    },
    async remove(id) {
      await del(id, open());
    },
  };
}

/** The queue in memory: for tests, and for a device whose storage is refused when losing a move is acceptable. */
export function memoryQueueStorage(): QueueStorage {
  const kept = new Map<string, QueuedEntry>();
  return {
    all: async () => [...kept.values()].map((entry) => structuredClone(entry)),
    put: async (entry) => {
      kept.set(entry.id, structuredClone(entry));
    },
    remove: async (id) => {
      kept.delete(id);
    },
  };
}
