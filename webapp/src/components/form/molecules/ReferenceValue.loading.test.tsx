import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setCallerGrants } from "@/auth/callerGrants";
import { registerResources } from "@/crud/registry";
import { res } from "@/test/fixtures";
import { ReferenceValue } from "./ReferenceValue";

// The label's link needs a router; what is asserted here is the label, so the link is a plain anchor.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const ID = "3f7a1c9e-1111-2222-3333-444455556666";

let release: (row: Record<string, unknown>) => void = () => {};
const pending = new Promise<Record<string, unknown>>((resolve) => {
  release = resolve;
});

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  registerResources([
    res({
      name: "slow-thing",
      entity: "SlowThing",
      module: "fixture_ref",
      label: { singular: "Thing", plural: "Things" },
      repository: () => ({ findById: () => pending }),
    } as never),
  ]);
});

function renderRef(variant: "link" | "inline") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MantineProvider>
        <ReferenceValue resource="slow-thing" id={ID} variant={variant} />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

describe("ReferenceValue while its target is read", () => {
  it.each(["link", "inline"] as const)(
    "shows a placeholder, not the start of the id (%s)",
    async (variant) => {
      const { container } = renderRef(variant);
      // A dim bar stands in, announced as loading; none of the id's characters are drawn.
      expect(container.querySelector("[data-reference-loading]")).not.toBeNull();
      expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Loading");
      expect(container.textContent).not.toContain("3f7a1c9e");
      expect(container.querySelector("[title]")).toBeNull();
    },
  );

  it("draws the label once the target is read, and the placeholder goes", async () => {
    const { container } = renderRef("link");
    release({ id: ID, name: "Torque wrench" });
    expect(await screen.findByText("Torque wrench")).toBeDefined();
    expect(container.querySelector("[data-reference-loading]")).toBeNull();
  });
});

describe("ReferenceValue for a target the caller may not read", () => {
  const SECRET = "9a8b7c6d-1111-2222-3333-444455556666";
  const reads: string[] = [];

  beforeAll(() => {
    registerResources([
      res({
        name: "locked-thing",
        entity: "LockedThing",
        module: "fixture_ref",
        label: { singular: "Locked", plural: "Locked things" },
        permissions: { read: "locked:read" },
        repository: () => ({
          findById: (id: string) => {
            reads.push(id);
            return Promise.resolve({ id, name: "Hidden name" });
          },
        }),
      } as never),
    ]);
  });
  afterEach(() => setCallerGrants(null));

  const renderLocked = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MantineProvider>
          <ReferenceValue resource="locked-thing" id={SECRET} />
        </MantineProvider>
      </QueryClientProvider>,
    );

  it("asks nothing of the service and links nowhere: the short id stands", () => {
    setCallerGrants({ roles: ["staff"], permissions: new Set(["other:read"]) });
    const { container } = renderLocked();
    expect(reads).toEqual([]);
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("9a8b7c6d…")).toBeDefined();
  });

  it("reads and names the target once the caller may read it", async () => {
    setCallerGrants({ roles: ["staff"], permissions: new Set(["locked:read"]) });
    renderLocked();
    expect(await screen.findByText("Hidden name")).toBeDefined();
    expect(reads).toEqual([SECRET]);
  });
});
