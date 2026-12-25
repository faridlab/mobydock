import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "@/lib/api/client";
import { OfflineError } from "@/lib/offline/OfflineError";
import { sendVerb, toFormData, useVerbCall, useVerbMutation } from "./verbCall";

const show = vi.fn();
vi.mock("@mantine/notifications", () => ({ notifications: { show: (o: unknown) => show(o) } }));

function setup<A>(opts: Parameters<typeof useVerbMutation<A>>[0]) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const invalidated: unknown[] = [];
  vi.spyOn(qc, "invalidateQueries").mockImplementation(async (f) => {
    invalidated.push(f?.queryKey);
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useVerbMutation<A>(opts), { wrapper });
  return { result, invalidated };
}

afterEach(() => {
  onlineManager.setOnline(true);
  show.mockReset();
});

describe("useVerbMutation", () => {
  it("refuses before sending when offline", async () => {
    onlineManager.setOnline(false);
    const run = vi.fn();
    const { result } = setup({ run, touches: ["expense"] });
    await act(async () => {
      await result.current.mutateAsync({}).catch(() => {});
    });
    expect(run).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.error).toBeInstanceOf(OfflineError));
  });

  it("makes stale what the call touched, and says it", async () => {
    const { result, invalidated } = setup<{ kind: string }>({
      run: async () => "ok",
      touches: (a) => ["inbox", a.kind],
      said: (a) => `Decided ${a.kind}`,
    });
    await act(async () => {
      await result.current.mutateAsync({ kind: "expense" });
    });
    expect(invalidated).toEqual([["inbox"], ["expense"]]);
    expect(show).toHaveBeenCalledWith({ message: "Decided expense" });
  });

  it("re-reads after a refusal the server answered, and hands the form its field errors", async () => {
    const { result, invalidated } = setup({
      run: async () => {
        throw new ApiError(422, "missing field", { employee_id: "This field is required." });
      },
      touches: ["timeoff-request"],
      refused: "Not sent",
    });
    await act(async () => {
      await result.current.mutateAsync({}).catch(() => {});
    });
    expect(invalidated).toEqual([["timeoff-request"]]);
    await waitFor(() =>
      expect(result.current.error?.fieldErrors).toEqual({ employee_id: "This field is required." }),
    );
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ title: "Not sent", color: "red" }));
  });

  it("leaves the cache alone when the server never answered", async () => {
    const { result, invalidated } = setup({
      run: async () => {
        throw new ApiError(0, "Failed to fetch");
      },
      touches: ["timeoff-request"],
    });
    await act(async () => {
      await result.current.mutateAsync({}).catch(() => {});
    });
    expect(invalidated).toEqual([]);
  });
});

describe("useVerbCall", () => {
  it("makes stale what one call names besides the hook's own", async () => {
    vi.spyOn(api, "post").mockResolvedValue(new Response("") as never);
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidated: unknown[] = [];
    vi.spyOn(qc, "invalidateQueries").mockImplementation(async (f) => {
      invalidated.push(f?.queryKey);
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useVerbCall({ touches: ["record-change-request"] }), {
      wrapper,
    });
    await act(async () => {
      await result.current.mutateAsync({
        path: "api/v1/x/y/apply",
        touches: ["employee", "employee-tax"],
      });
    });
    expect(invalidated).toEqual([["record-change-request"], ["employee"], ["employee-tax"]]);
  });

  it("sends a verb a module mounts as PUT with that method", async () => {
    const put = vi
      .spyOn(api, "put")
      .mockResolvedValue(new Response(null, { status: 204 }) as never);
    const post = vi.spyOn(api, "post");
    post.mockClear();
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useVerbCall({ touches: ["calendar-event-attendee"] }), {
      wrapper,
    });
    await act(async () => {
      await result.current.mutateAsync({
        path: "api/v1/calendar/event-attendees/t/state",
        method: "put",
        body: { state: "accepted" },
      });
    });
    expect(put).toHaveBeenCalledWith("api/v1/calendar/event-attendees/t/state", {
      json: { state: "accepted" },
    });
    expect(post).not.toHaveBeenCalled();
  });
});

describe("a call that settles a row", () => {
  it("shows the state the call implies at once, and keeps it while the server has not caught up", async () => {
    vi.useFakeTimers();
    try {
      const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
      const key = ["widget", "list"];
      qc.setQueryData(key, { data: [{ id: "w1", status: "processing" }], total: 1 });
      // The server answers the command but has not yet updated the row: every re-read finds the old state.
      vi.spyOn(qc, "invalidateQueries").mockImplementation(async () => {});
      vi.spyOn(api, "post").mockReturnValue({
        text: async () => "",
      } as unknown as ReturnType<typeof api.post>);
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      );
      const { result } = renderHook(() => useVerbCall({ touches: ["widget"] }), { wrapper });

      await act(async () => {
        await result.current.mutateAsync({
          path: "api/v1/admin/widgets/w1/pay",
          settles: { resource: "widget", id: "w1", patch: { status: "paid" } },
        });
      });

      const rows = () => (qc.getQueryData(key) as { data: { status: string }[] }).data;
      expect(rows()[0].status).toBe("paid"); // shown at once, before any re-read
      await vi.advanceTimersByTimeAsync(2000);
      expect(rows()[0].status).toBe("paid"); // still shown after the first re-read found the old state
    } finally {
      vi.useRealTimers();
    }
  });

  it("changes nothing when the call carries no settled state", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const key = ["widget", "list"];
    qc.setQueryData(key, { data: [{ id: "w1", status: "processing" }], total: 1 });
    vi.spyOn(qc, "invalidateQueries").mockImplementation(async () => {});
    vi.spyOn(api, "post").mockReturnValue({ text: async () => "" } as unknown as ReturnType<
      typeof api.post
    >);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useVerbCall({ touches: ["widget"] }), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ path: "api/v1/admin/widgets/w1/pay" });
    });
    expect((qc.getQueryData(key) as { data: { status: string }[] }).data[0].status).toBe(
      "processing",
    );
  });
});

describe("a call that carries a file", () => {
  it("sends multipart form data, with booleans as 1 and 0 and blanks left out", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ text: async () => "" } as never);
    post.mockClear();
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useVerbCall({ touches: ["payment"] }), { wrapper });
    const proof = new File(["x"], "bukti.png", { type: "image/png" });

    await act(async () => {
      await result.current.mutateAsync({
        path: "api/v1/admin/payments/payments/p1/confirm-transfer",
        body: { reference: "TRF-1", proof, notify: true, note: "" },
      });
    });

    const [, init] = post.mock.calls.at(-1) as unknown as [
      string,
      { body: FormData; json?: unknown },
    ];
    expect(init.json).toBeUndefined();
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.get("reference")).toBe("TRF-1");
    expect((init.body.get("proof") as File).name).toBe("bukti.png");
    expect(init.body.get("notify")).toBe("1");
    expect(init.body.has("note")).toBe(false);
    post.mockRestore();
  });

  it("builds list and object values a Laravel request can read", () => {
    const form = toFormData({ ids: ["a", "b"], meta: { k: 1 }, off: false, n: 3 });
    expect(form.getAll("ids[]")).toEqual(["a", "b"]);
    expect(form.get("meta")).toBe('{"k":1}');
    expect(form.get("off")).toBe("0");
    expect(form.get("n")).toBe("3");
  });
});

describe("sendVerb headers", () => {
  it("sends the headers it is given and reports an answer the service replayed", async () => {
    const post = vi
      .spyOn(api, "post")
      .mockImplementation(
        () =>
          Promise.resolve(
            new Response("{}", { headers: { "Idempotent-Replayed": "true" } }),
          ) as never,
      );
    const onReplayed = vi.fn();
    await sendVerb({
      path: "api/v1/x",
      body: { a: 1 },
      headers: { "Idempotency-Key": "k1" },
      onReplayed,
    });
    expect(post).toHaveBeenCalledWith("api/v1/x", {
      json: { a: 1 },
      headers: { "Idempotency-Key": "k1" },
    });
    expect(onReplayed).toHaveBeenCalledOnce();
    post.mockRestore();
  });
});
