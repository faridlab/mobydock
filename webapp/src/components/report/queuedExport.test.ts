import { describe, expect, it, vi } from "vitest";
import { ExportFailed, ExportTimeout, type QueuedExport, runQueuedExport } from "./queuedExport";

const spec = (
  answers: Awaited<ReturnType<QueuedExport["status"]>>[],
  over: Partial<QueuedExport> = {},
) => {
  const queue = [...answers];
  const save = vi.fn(async () => {});
  const status = vi.fn(async () => queue.shift() ?? { state: "pending" as const });
  return {
    save,
    status,
    spec: {
      start: vi.fn(async () => "file-1"),
      status,
      save,
      sleep: async () => {},
      ...over,
    } satisfies QueuedExport,
  };
};

describe("a report file made in the background", () => {
  it("queues the file, waits while it is pending and saves it once done", async () => {
    const {
      spec: s,
      save,
      status,
    } = spec([{ state: "pending" }, { state: "pending" }, { state: "done" }]);
    await runQueuedExport("sales", s);
    expect(s.start).toHaveBeenCalledWith("sales");
    expect(status).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenCalledWith("file-1", "sales");
  });

  it("stops with the service's reason when the file could not be made, and saves nothing", async () => {
    const { spec: s, save } = spec([{ state: "failed", error: "No rows" }]);
    await expect(runQueuedExport("sales", s)).rejects.toThrow(ExportFailed);
    await expect(
      runQueuedExport("sales", spec([{ state: "failed", error: "No rows" }]).spec),
    ).rejects.toThrow("No rows");
    expect(save).not.toHaveBeenCalled();
  });

  it("gives up on a file that never finishes", async () => {
    const { spec: s, status } = spec([], { maxPolls: 3 });
    await expect(runQueuedExport("sales", s)).rejects.toThrow(ExportTimeout);
    expect(status).toHaveBeenCalledTimes(3);
  });

  it("waits the given time between two looks", async () => {
    const sleep = vi.fn(async () => {});
    const { spec: s } = spec([{ state: "pending" }, { state: "done" }], { sleep, pollMs: 250 });
    await runQueuedExport("sales", s);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(250);
  });
});
