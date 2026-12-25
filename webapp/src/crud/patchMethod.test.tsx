import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { shelf } from "@/test/fixtures";
import { useResourcePatch } from "./hooks";
import type { AnyResourceDescriptor } from "./types";

/** A change to one record goes as a PATCH, or as a PUT of the fields sent where the service has no PATCH. */
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const described = (patchMethod?: "put") => {
  const update = vi.fn(async () => ({}));
  const patch = vi.fn(async () => ({}));
  const d = {
    ...shelf,
    patchMethod,
    repository: () => ({ update }),
    service: () => ({ patch }),
  } as unknown as AnyResourceDescriptor;
  return { d, update, patch };
};

describe("how a change is sent", () => {
  it("patches the changed fields by default", async () => {
    const { d, update, patch } = described();
    const { result } = renderHook(() => useResourcePatch(d), { wrapper });
    await act(() => result.current.mutateAsync({ id: "s1", body: { name: "Front" } }));
    expect(patch).toHaveBeenCalledWith("s1", { name: "Front" });
    expect(update).not.toHaveBeenCalled();
  });

  it("puts the changed fields where the service takes a change as a PUT", async () => {
    const { d, update, patch } = described("put");
    const { result } = renderHook(() => useResourcePatch(d), { wrapper });
    await act(() => result.current.mutateAsync({ id: "s1", body: { name: "Front" } }));
    expect(update).toHaveBeenCalledWith("s1", { name: "Front" });
    expect(patch).not.toHaveBeenCalled();
  });
});
