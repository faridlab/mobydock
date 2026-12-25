import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { describe, expect, it } from "vitest";
import { OfflineQueue } from "./OfflineQueue";
import { idbQueueStorage } from "./storage";
import type { QueuedEntry } from "./types";

const entry = (id: string, seq: number, extra: Partial<QueuedEntry> = {}): QueuedEntry => ({
  id,
  seq,
  owner: "u1",
  createdAt: "2026-12-04T09:00:00.000Z",
  kind: "step",
  requests: [{ method: "POST", path: "a/b", json: { move_id: id } }],
  done: 0,
  attempts: 0,
  state: "pending",
  ...extra,
});

describe("the queue in IndexedDB", () => {
  it("keeps moves across a new storage on the same database, and removes them", async () => {
    const name = "queue-keeps";
    await idbQueueStorage(name).put(entry("m1", 1));
    await idbQueueStorage(name).put(entry("m2", 2, { state: "refused" }));

    const reopened = idbQueueStorage(name);
    expect((await reopened.all()).map((e) => [e.id, e.state]).sort()).toEqual([
      ["m1", "pending"],
      ["m2", "refused"],
    ]);

    await reopened.remove("m1");
    expect((await idbQueueStorage(name).all()).map((e) => e.id)).toEqual(["m2"]);
  });

  it("keeps a photo as a file, not as text", async () => {
    const storage = idbQueueStorage("queue-photo");
    const photo = new NodeBlob(["jpeg-bytes"], { type: "image/jpeg" });
    await storage.put(
      entry("m1", 1, {
        requests: [{ method: "POST", path: "a/proof", form: { photo: photo as unknown as Blob } }],
      }),
    );

    const [kept] = await idbQueueStorage("queue-photo").all();
    const back = kept?.requests[0]?.form?.photo as Blob;
    expect(back.type).toBe("image/jpeg");
    expect(await back.text()).toBe("jpeg-bytes");
  });

  it("is kept in a database of its own, not the query cache's", async () => {
    await idbQueueStorage("queue-own").put(entry("m1", 1));
    const names = (await indexedDB.databases()).map((db) => db.name);
    expect(names).toContain("queue-own");
    expect(names).not.toContain("backbone.queryCache");
  });

  it("brings a move back after the app restarted and sends it in order", async () => {
    const name = "queue-restart";
    const sent: string[] = [];
    const first = new OfflineQueue({
      storage: idbQueueStorage(name),
      send: async () => {},
      owner: () => "u1",
      isOnline: () => false,
      newId: () => "m-1",
    });
    await first.submit({
      kind: "step",
      build: ({ id }) => [{ method: "POST", path: "a/1", json: { id } }],
    });

    const second = new OfflineQueue({
      storage: idbQueueStorage(name),
      send: async (request) => {
        sent.push(request.path);
      },
      owner: () => "u1",
      isOnline: () => true,
    });
    await second.flush();

    expect(sent).toEqual(["a/1"]);
    expect(await idbQueueStorage(name).all()).toEqual([]);
  });
});
