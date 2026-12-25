import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useToasts } from "@/components/toastStore";
import { shelf } from "@/test/fixtures";
import { ReorderView } from "./ReorderView";
import type { ReorderSpec } from "./reorder";
import type { AnyResourceDescriptor } from "./types";

type Row = { id: string; name: string; position: number; parent_id?: string | null };

const SHELVES: Row[] = [
  { id: "a", name: "Alpha", position: 0 },
  { id: "b", name: "Beta", position: 1 },
  { id: "c", name: "Gamma", position: 2 },
  { id: "c1", name: "Gamma one", position: 0, parent_id: "c" },
  { id: "c2", name: "Gamma two", position: 1, parent_id: "c" },
];

/** A beat between keystrokes, as a person leaves one: the grid measures the rows after a pick-up. */
/** A row's handle with its dragging in place: the drag-and-drop part is fetched on demand, so it arrives a moment after the rows. */
const dragReady = async (row: string) => {
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: `Move ${row}` }).getAttribute("aria-roledescription"),
    ).toBe("sortable"),
  );
};

const beat = () => new Promise((done) => setTimeout(done, 30));

function setup(
  opts: { patch?: (id: string, body: unknown) => Promise<unknown>; spec?: ReorderSpec } = {},
) {
  const rows = SHELVES.map((r) => ({ ...r }));
  const findAll = vi.fn(async () => ({ data: rows, total: rows.length }));
  const patch = vi.fn(
    opts.patch ?? (async (id: string, body: unknown) => ({ id, ...(body as object) })),
  );
  const update = vi.fn(async (id: string, body: unknown) => ({ id, ...(body as object) }));
  const d = {
    ...shelf,
    reorder: opts.spec ?? shelf.reorder,
    repository: () => ({ findAll, update }),
    service: () => ({ patch }),
  } as unknown as AnyResourceDescriptor;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <ReorderView descriptor={d} />
      </QueryClientProvider>
    </MantineProvider>,
  );
  return { patch, update, findAll };
}

/** jsdom lays nothing out: stack the rows 60px apart so a move has somewhere to go. */
function layOut() {
  screen.getAllByRole("listitem").forEach((row, i) => {
    const rect = {
      x: 0,
      y: i * 60,
      left: 0,
      top: i * 60,
      width: 300,
      height: 56,
      right: 300,
      bottom: i * 60 + 56,
    };
    row.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  });
}

/** Pick up the row by its handle, press `key` `times`, and drop it. */
async function move(name: string, key: "ArrowDown" | "ArrowUp" | null, times = 1) {
  const handle = screen.getByRole("button", { name: `Move ${name}` });
  handle.focus();
  await act(async () => {
    fireEvent.keyDown(handle, { key: " ", code: "Space" });
    await beat();
  });
  for (let i = 0; key && i < times; i++) {
    await act(async () => {
      fireEvent.keyDown(document, { key, code: key });
      await beat();
    });
  }
  await act(async () => {
    fireEvent.keyDown(document, { key: " ", code: "Space" });
    await beat();
  });
}

const names = () =>
  screen.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent ?? "");

beforeEach(() => {
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

describe("the ordering mode", () => {
  it("shows the top level in place order, a handle on each row, and the way into a branch", async () => {
    setup();
    await dragReady("Alpha");
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
    for (const handle of screen.getAllByRole("button", { name: /^Move / })) {
      expect(handle.getAttribute("aria-roledescription")).toBe("sortable");
    }
    fireEvent.click(screen.getByRole("button", { name: /Order what is under Gamma/ }));
    expect(names()).toEqual(["Gamma one", "Gamma two"]);
  });

  it("moves a row with the keyboard and saves only the records whose place changed", async () => {
    const { patch } = setup();
    await dragReady("Beta");
    layOut();
    await move("Beta", "ArrowDown");
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    // Beta and Gamma swap; Alpha stays at 0 and is not written.
    expect(patch).toHaveBeenCalledWith("b", { position: 2 });
    expect(patch).toHaveBeenCalledWith("c", { position: 1 });
    expect(patch.mock.calls.some(([id]) => id === "a")).toBe(false);
    await waitFor(() => expect(names()).toEqual(["Alpha", "Gamma", "Beta"]));
    await waitFor(() =>
      expect(useToasts.getState().toasts.map((t) => t.text)).toContain("Order saved"),
    );
    expect(useToasts.getState().toasts.at(-1)?.action?.label).toBe("Undo");
  });

  it("sends nothing for a drop that leaves the row where it was", async () => {
    const { patch, update } = setup();
    await dragReady("Beta");
    layOut();
    await move("Beta", null);
    await beat();
    expect(patch).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("puts the order back when the service refuses, and writes back what had landed", async () => {
    const { patch } = setup({
      patch: async (id, body) => {
        if (id === "c" && (body as { position: number }).position === 1) throw new Error("refused");
        return { id };
      },
    });
    await dragReady("Beta");
    layOut();
    await move("Beta", "ArrowDown");
    await waitFor(() =>
      expect(useToasts.getState().toasts.map((t) => t.text)).toContain(
        "The order could not be saved, so it was put back.",
      ),
    );
    expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
    // Beta's write landed, so it is written back to where it was.
    expect(patch).toHaveBeenCalledWith("b", { position: 2 });
    expect(patch).toHaveBeenCalledWith("b", { position: 1 });
  });

  it("writes a place with the verb and body the resource names", async () => {
    const { patch, update } = setup({
      spec: {
        field: "position",
        method: "put",
        body: (row, value) => ({ name: row.name, position: value }),
      },
    });
    await dragReady("Alpha");
    layOut();
    await move("Alpha", "ArrowDown");
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update).toHaveBeenCalledWith("a", { name: "Alpha", position: 1 });
    expect(update).toHaveBeenCalledWith("b", { name: "Beta", position: 0 });
    expect(patch).not.toHaveBeenCalled();
  });
  describe("with a service that takes a whole level's order in one call", () => {
    const levelSpec = (writeLevel: ReorderSpec["writeLevel"]): ReorderSpec => ({
      field: "position",
      writeLevel,
    });

    it("sends the level's ids in their new order once, and writes no record on its own", async () => {
      const writeLevel = vi.fn(async () => ({}));
      const { patch, update } = setup({ spec: levelSpec(writeLevel) });
      await dragReady("Beta");
      layOut();
      await move("Beta", "ArrowDown");
      await waitFor(() => expect(writeLevel).toHaveBeenCalledTimes(1));
      // The top level: Alpha, Gamma, Beta; Gamma's children are another level.
      expect(writeLevel).toHaveBeenCalledWith(["a", "c", "b"], { parent: null });
      expect(patch).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(useToasts.getState().toasts.map((t) => t.text)).toContain("Order saved"),
      );
    });

    it("undoes a saved order by sending the level as it was", async () => {
      const writeLevel = vi.fn(async () => ({}));
      setup({ spec: levelSpec(writeLevel) });
      await dragReady("Beta");
      layOut();
      await move("Beta", "ArrowDown");
      await waitFor(() => expect(useToasts.getState().toasts.at(-1)?.action?.label).toBe("Undo"));
      await act(async () => {
        useToasts.getState().toasts.at(-1)?.action?.run();
        await beat();
      });
      await waitFor(() => expect(writeLevel).toHaveBeenCalledTimes(2));
      expect(writeLevel).toHaveBeenLastCalledWith(["a", "b", "c"], { parent: null });
    });

    it("names the parent of a level that is under a record", async () => {
      const writeLevel = vi.fn(async () => ({}));
      setup({ spec: levelSpec(writeLevel) });
      await dragReady("Alpha");
      fireEvent.click(screen.getByRole("button", { name: /Order what is under Gamma/ }));
      await dragReady("Gamma one");
      layOut();
      await move("Gamma one", "ArrowDown");
      await waitFor(() => expect(writeLevel).toHaveBeenCalledTimes(1));
      expect(writeLevel).toHaveBeenCalledWith(["c2", "c1"], { parent: "c" });
    });

    it("puts the order back when the call is refused, with nothing to write back", async () => {
      const writeLevel = vi.fn(async () => {
        throw new Error("refused");
      });
      const { patch, update } = setup({ spec: levelSpec(writeLevel) });
      await dragReady("Beta");
      layOut();
      await move("Beta", "ArrowDown");
      await waitFor(() =>
        expect(useToasts.getState().toasts.map((t) => t.text)).toContain(
          "The order could not be saved, so it was put back.",
        ),
      );
      expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
      expect(writeLevel).toHaveBeenCalledTimes(1);
      expect(patch).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });
  });
});
