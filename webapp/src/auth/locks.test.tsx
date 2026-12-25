import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lacks, useLacks } from "./locks";

vi.mock("@/auth/AuthProvider", async () =>
  (await import("@/test/auth")).signedInAs((permission) => permission !== "order:refund"),
);

afterEach(cleanup);

function Probe({ permissions }: { permissions: string[] }) {
  return <output>{String(useLacks(...permissions))}</output>;
}

describe("lacks", () => {
  const can = (p: string) => p.startsWith("order:");

  it("is true when any permission is missing", () => {
    expect(lacks(can, "order:read", "user:read")).toBe(true);
    expect(lacks(can, "user:read")).toBe(true);
  });

  it("is false when the caller holds all of them, and for none", () => {
    expect(lacks(can, "order:read", "order:ship")).toBe(false);
    expect(lacks(can)).toBe(false);
  });

  it("is what the menu's locked test asks, over the same session", () => {
    const item = { locked: () => lacks(can, "order:refund", "user:read") };
    expect(item.locked()).toBe(true);
  });
});

describe("useLacks", () => {
  it("reads the signed-in caller's own can()", () => {
    render(<Probe permissions={["order:read"]} />);
    expect(screen.getByRole("status").textContent).toBe("false");
    cleanup();
    render(<Probe permissions={["order:read", "order:refund"]} />);
    expect(screen.getByRole("status").textContent).toBe("true");
  });
});
