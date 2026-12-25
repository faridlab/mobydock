import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useResourceCreate } from "@/crud/hooks";
import type { AnyResourceDescriptor } from "@/crud/types";
import { assertOnline, OfflineError } from "@/lib/offline/OfflineError";

/**
 * The offline write guard: every CRUD mutation passes through `online()` in
 * crud/hooks.ts, which rejects with OfflineError while offline (the app is
 * read-only offline — docs/plan/offline-capability/). `onlineManager.setOnline`
 * is TanStack's supported way to simulate connectivity in tests.
 */

afterEach(() => {
  onlineManager.setOnline(true);
});

describe("assertOnline", () => {
  it("throws OfflineError (an ApiError with status 0) when offline", () => {
    onlineManager.setOnline(false);
    try {
      assertOnline();
      expect.unreachable("assertOnline should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(OfflineError);
      expect((err as OfflineError).name).toBe("OfflineError");
      expect((err as OfflineError).status).toBe(0);
    }
  });

  it("does nothing when online", () => {
    onlineManager.setOnline(true);
    expect(() => assertOnline()).not.toThrow();
  });
});

describe("useResourceCreate offline", () => {
  function setup() {
    const create = vi.fn().mockResolvedValue({ id: "1" });
    const d = {
      name: "thing",
      label: { singular: "Thing", plural: "Things" },
      repository: () => ({ create }),
    } as unknown as AnyResourceDescriptor;
    // Mirror the app default: mutations must NOT pause offline (networkMode
    // "always"), or the guard never runs and the UI spins forever.
    const qc = new QueryClient({
      defaultOptions: { mutations: { retry: 0, networkMode: "always" } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    return { create, d, wrapper };
  }

  it("rejects with OfflineError and never calls the repository", async () => {
    const { create, d, wrapper } = setup();
    onlineManager.setOnline(false);
    const { result } = renderHook(() => useResourceCreate(d), { wrapper });
    // mutate() (not mutateAsync) — same as the engine's call sites; the
    // observer owns the rejection so nothing leaks as an unhandled promise.
    result.current.mutate({ name: "x" });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ name: "OfflineError", status: 0 });
    expect(create).not.toHaveBeenCalled();
  });

  it("calls the repository when online", async () => {
    const { create, d, wrapper } = setup();
    onlineManager.setOnline(true);
    const { result } = renderHook(() => useResourceCreate(d), { wrapper });
    result.current.mutate({ name: "x" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(create).toHaveBeenCalledWith({ name: "x" });
  });
});
