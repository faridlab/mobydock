import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { theme } from "@/components/theme/theme";
import { ListSelectionBar } from "@/crud/pages/ListSelectionBar";

// The permission gate reads the signed-in principal, which this test has no opinion about: it is about
// WHERE the bar sits and what it says. Standing the gate down keeps the subject of the test to one thing.
vi.mock("@/crud/Gate", () => ({
  Gate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

/**
 * The bulk-selection bar floats over the page instead of riding the table's toolbar, so that a long list
 * cannot scroll the count and the actions out of reach. Two things have to hold for that to be true, and
 * neither is visible from the call site:
 *
 * - it renders OUTSIDE the table's own subtree, as a sibling lifted out of the flow. A bar fed through the
 *   toolbar slot would scroll with the toolbar, and would also open an empty toolbar band on every
 *   selection;
 * - it appears only while something is selected, and says how much.
 */
const noop = () => {};
const pending = { batchDelete: false, batchRestore: false, batchPermanentDelete: false };

function renderBar(count: number, trash = false) {
  return render(
    <MantineProvider theme={theme}>
      <div data-testid="table-stand-in">rows</div>
      <ListSelectionBar
        count={count}
        trash={trash}
        canBatch
        pending={pending}
        onClear={noop}
        onBulkEdit={noop}
        onBulkDelete={noop}
        onBulkRestore={noop}
        onBulkPermanentDelete={vi.fn()}
      />
    </MantineProvider>,
  );
}

describe("the bulk-selection bar", () => {
  it("shows nothing until something is selected", () => {
    renderBar(0);
    expect(screen.queryByRole("region", { name: "Selection actions" })).toBeNull();
  });

  it("says how many are selected, and offers the bulk actions", async () => {
    renderBar(3);
    const bar = await screen.findByRole("region", { name: "Selection actions" });
    expect(bar.textContent).toContain("3 selected");
    expect(await screen.findByRole("button", { name: /edit selected/i })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /delete selected/i })).toBeTruthy();
  });

  it("offers restore and delete-forever in the trash, not edit and delete", async () => {
    renderBar(2, true);
    await screen.findByRole("region", { name: "Selection actions" });
    expect(screen.queryByRole("button", { name: /edit selected/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^delete selected/i })).toBeNull();
    expect(screen.getByRole("button", { name: /restore/i })).toBeTruthy();
  });

  it("floats over the page rather than inside the table", async () => {
    const { container } = renderBar(2);
    const bar = await screen.findByRole("region", { name: "Selection actions" });
    const table = screen.getByTestId("table-stand-in");
    await waitFor(() => expect(table.contains(bar)).toBe(false));
    // Lifted out of the flow: the bar is pinned to the viewport, not laid out after the rows, which is
    // what keeps it on screen at any scroll position.
    const pinned = container.ownerDocument.body.querySelector(
      '[class*="Affix"], [style*="position: fixed"]',
    );
    expect(pinned).not.toBeNull();
  });
});
