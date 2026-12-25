import { MantineProvider } from "@mantine/core";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OfflineQueueBadge } from "@/components/OfflineQueueBadge";
import { OfflineQueue } from "./OfflineQueue";
import { memoryQueueStorage } from "./storage";
import { useOfflineQueue } from "./useOfflineQueue";

afterEach(() => vi.restoreAllMocks());

function make(online: boolean, refuse = false) {
  let on = online;
  const sent: string[] = [];
  const queue = new OfflineQueue({
    storage: memoryQueueStorage(),
    send: async (request) => {
      if (refuse) throw { status: 409, code: "invalid_transition", message: "Not allowed" };
      sent.push(request.path);
    },
    owner: () => "u1",
    isOnline: () => on,
  });
  return { queue, sent, setOnline: (v: boolean) => (on = v) };
}

const move = (path: string) => ({
  kind: "step",
  build: () => [{ method: "POST" as const, path }],
});

describe("useOfflineQueue", () => {
  it("lists the waiting moves and sends them once the screen runs the queue", async () => {
    const { queue, sent, setOnline } = make(false);
    const { result } = renderHook(() => useOfflineQueue(queue, "u1"));
    await act(async () => {
      await queue.submit(move("a/1"));
    });
    expect(result.current.pending).toHaveLength(1);

    setOnline(true);
    await act(async () => {
      await queue.flush();
    });

    expect(sent).toEqual(["a/1"]);
    expect(result.current.pending).toHaveLength(0);
  });

  it("lists a refused move apart, and the person may try it again or dismiss it", async () => {
    const { queue, setOnline } = make(false, true);
    const { result } = renderHook(() => useOfflineQueue(queue, "u1"));
    await act(async () => {
      await queue.submit(move("a/1"));
    });
    setOnline(true);
    await act(async () => {
      await queue.flush();
    });

    await waitFor(() => expect(result.current.refused).toHaveLength(1));
    expect(result.current.refused[0]?.failure?.message).toBe("Not allowed");
    expect(result.current.pending).toHaveLength(0);

    await act(async () => {
      await result.current.discard(result.current.refused[0]?.id as string);
    });
    expect(result.current.refused).toHaveLength(0);
  });
});

describe("OfflineQueueBadge", () => {
  const show = (props: { count: number; sending?: boolean }) =>
    render(
      <MantineProvider>
        <OfflineQueueBadge {...props} />
      </MantineProvider>,
    );

  it("says how many moves wait for the signal", () => {
    show({ count: 2 });
    expect(screen.getByText("Waiting for signal (2)")).toBeTruthy();
  });

  it("says they are being sent while the queue sends", () => {
    show({ count: 2, sending: true });
    expect(screen.getByText("Sending (2)")).toBeTruthy();
  });

  it("shows nothing at zero", () => {
    const { container } = show({ count: 0 });
    expect(container.querySelector("[data-offline-queue]")).toBeNull();
  });
});
