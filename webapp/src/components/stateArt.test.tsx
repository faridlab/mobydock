import { MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NotFoundPage } from "@/features/not-found/NotFoundPage";
import { ApiError } from "@/lib/api/client";
import { LoadError } from "./LoadError";
import { RoutePending } from "./page/RoutePending";
import { ShellPending } from "./page/ShellPending";
import { EmptyState } from "./primitives";
import { STATE_ART_KINDS, type StateArtProps, setStateArt } from "./stateArt";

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
});

/** A product's drawing: says which kind and place it was asked for, so a test can read it. */
function Drawing({ kind, place }: StateArtProps) {
  return <svg data-testid="art" data-kind={kind} data-place={place} />;
}

const wrap = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);
const drawn = () => screen.queryByTestId("art");

afterEach(() => {
  for (const kind of STATE_ART_KINDS) setStateArt(kind, null);
});

describe("art for whole-area states", () => {
  it("keeps the skeleton's own tile when the product gave no drawing", () => {
    const { container } = wrap(<EmptyState title="No invoices yet" />);
    expect(drawn()).toBeNull();
    expect(container.querySelector("[data-state-art]")).toBeNull();
    expect(container.querySelector("svg.tabler-icon")).not.toBeNull();
  });

  it("draws the product's drawing over an empty place, sized to the place, and hides it from a screen reader", () => {
    setStateArt("empty", Drawing);
    const { container } = wrap(<EmptyState title="No invoices yet" compact />);
    expect(drawn()?.dataset).toMatchObject({ kind: "empty", place: "compact" });
    expect(container.querySelector("[data-state-art]")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector("svg.tabler-icon")).toBeNull();
    expect(screen.getByText("No invoices yet")).toBeTruthy();
  });

  it("lets a caller ask for the no-results drawing, and falls back to the icon when only `empty` is set", () => {
    setStateArt("empty", Drawing);
    wrap(<EmptyState title="Nothing matches" art="noResults" />);
    expect(drawn()).toBeNull();
    setStateArt("noResults", Drawing);
    wrap(<EmptyState title="Nothing matches either" art="noResults" />);
    expect(drawn()?.dataset.kind).toBe("noResults");
  });

  it.each([
    [0, "offline"],
    [403, "forbidden"],
    [404, "gone"],
    [500, "error"],
  ])("gives a failed load with status %s the %s drawing", (status, kind) => {
    for (const k of STATE_ART_KINDS) setStateArt(k, Drawing);
    wrap(<LoadError error={new ApiError(status, "boom")} what="invoices" />);
    expect(drawn()?.dataset).toMatchObject({ kind, place: "compact" });
  });

  it("draws the not-found page's art as the subject of the page", async () => {
    setStateArt("notFound", Drawing);
    const router = createRouter({
      routeTree: createRootRoute({ component: () => <NotFoundPage /> }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    wrap(<RouterProvider router={router} />);
    await waitFor(() =>
      expect(drawn()?.dataset).toMatchObject({ kind: "notFound", place: "page" }),
    );
  });

  it("shows the product's wait in place of the loader and the placeholder rows, still as a busy status", () => {
    setStateArt("loading", Drawing);
    const shell = wrap(<ShellPending />);
    expect(drawn()?.dataset).toMatchObject({ kind: "loading", place: "page" });
    expect(shell.getByRole("status").getAttribute("aria-busy")).toBe("true");
    shell.unmount();
    const route = wrap(<RoutePending />);
    expect(drawn()?.dataset).toMatchObject({ kind: "loading", place: "area" });
    expect(route.getByRole("status")).toBeTruthy();
  });

  it("returns to the skeleton's drawing when the product takes its own back", () => {
    setStateArt("empty", Drawing);
    setStateArt("empty", null);
    wrap(<EmptyState title="No invoices yet" />);
    expect(drawn()).toBeNull();
  });
});
