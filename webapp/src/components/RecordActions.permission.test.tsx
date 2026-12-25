import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { setCallerGrants } from "@/auth/callerGrants";
import { RecordActions } from "@/components/RecordActions";
import type { AnyResourceDescriptor } from "@/crud/types";

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  setCallerGrants(null);
});

const descriptor = {
  name: "parcel",
  label: { singular: "Parcel", plural: "Parcels" },
  schema: { create: z.object({}), update: z.object({}), entity: z.object({ id: z.string() }) },
  actions: [
    {
      id: "pack",
      label: "Pack it",
      role: "forward",
      permission: "parcel:pack",
      verb: { path: () => "x/pack" },
    },
    {
      id: "hold",
      label: "Put on hold",
      permission: "parcel:hold",
      verb: { path: () => "x/hold" },
    },
    { id: "look", label: "Look closer", verb: { path: () => "x/look" } },
  ],
} as unknown as AnyResourceDescriptor;

const show = () =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <RecordActions descriptor={descriptor} row={{ id: "p1" }} />
      </QueryClientProvider>
    </MantineProvider>,
  );

const buttons = () => screen.getAllByRole("button").map((b) => b.textContent);

describe("RecordActions and a move's permission", () => {
  it("draws only the moves the caller may make", () => {
    setCallerGrants({ roles: ["staff"], permissions: new Set(["parcel:pack"]) });
    show();
    expect(buttons()).toEqual(expect.arrayContaining(["Pack it", "Look closer"]));
    expect(screen.queryByRole("button", { name: "Put on hold" })).toBeNull();
  });

  it("draws the move that names none for a caller who holds nothing, and not the others", () => {
    setCallerGrants({ roles: ["staff"], permissions: new Set(["parcel:read"]) });
    show();
    expect(screen.getByRole("button", { name: "Look closer" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pack it" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Put on hold" })).toBeNull();
  });

  it("draws every move for a caller who holds them all", () => {
    setCallerGrants({ roles: ["staff"], permissions: new Set(["parcel:*"]) });
    show();
    for (const name of ["Pack it", "Look closer"])
      expect(screen.getByRole("button", { name })).toBeTruthy();
    // The neutral move may sit in an overflow menu; it is not hidden by the permission.
    expect(
      screen.queryByText("Put on hold") ?? screen.queryByRole("button", { name: "More actions" }),
    ).toBeTruthy();
  });
});
