import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { type OfferRow, offers } from "@/test/fixtures";
import { RecordCard, RecordPicker, type RecordPickerTab } from "./shared";

afterEach(() => {
  cleanup();
  setLocale("en");
  vi.restoreAllMocks();
});

/** Every test gets a cache of its own, so one tab's rows never leak into the next test. */
function show(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MantineProvider env="test">{node}</MantineProvider>
    </QueryClientProvider>,
  );
}

async function showInRouter(node: ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => node }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(
    <MantineProvider env="test">
      <RouterProvider router={router} />
    </MantineProvider>,
  );
}

describe("RecordCard", () => {
  it("is a link to a screen of the app when it has an address", async () => {
    await showInRouter(
      <RecordCard
        picture={<i data-testid="pic" />}
        title="Quarterly plan"
        lines="Approved"
        to="/plans/7"
        kind="plan"
      />,
    );
    const link = await screen.findByRole("link", { name: /Quarterly plan/ });
    expect(link.getAttribute("href")).toBe("/plans/7");
    expect(link.getAttribute("data-kind")).toBe("plan");
    expect(within(link).getByTestId("pic")).toBeTruthy();
    expect(within(link).getByText("Approved")).toBeTruthy();
  });

  it("is plain text when the record cannot be opened, and bare without a picture", () => {
    show(<RecordCard title="Quarterly plan" block />);
    expect(screen.queryByRole("link")).toBeNull();
    const card = screen.getByText("Quarterly plan").closest("[data-bare]");
    expect(card?.getAttribute("data-block")).toBe("true");
  });
});

type Item = { id: string; name: string };
const items = (from: number, to: number): Item[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    id: `i${from + i}`,
    name: `Item ${from + i}`,
  }));

function tab(over: Partial<RecordPickerTab<Item>> = {}): RecordPickerTab<Item> {
  return {
    key: "items",
    label: "Items",
    searchLabel: "Search items",
    read: async () => ({ rows: items(1, 3), hasMore: false }),
    rowKey: (r) => r.id,
    rowLabel: (r) => r.name,
    render: (r) => <RecordCard flat title={r.name} />,
    onPick: () => {},
    ...over,
  };
}

const open = (tabs: RecordPickerTab<Item>[], onClose = () => {}) =>
  show(<RecordPicker opened onClose={onClose} title="Attach" tabs={tabs} />);

describe("RecordPicker", () => {
  it("lists what the tab reads and hands the pressed row to onPick", async () => {
    const onPick = vi.fn();
    open([tab({ onPick })]);
    fireEvent.click(await screen.findByRole("button", { name: "Item 2" }));
    expect(onPick).toHaveBeenCalledWith({ id: "i2", name: "Item 2" });
  });

  it("draws no tab bar for one list and one for several, each read on its own", async () => {
    const other = tab({
      key: "others",
      label: "Others",
      read: async () => ({ rows: [{ id: "o1", name: "Other 1" }], hasMore: false }),
    });
    const { unmount } = open([tab()]);
    await screen.findByRole("button", { name: "Item 1" });
    expect(screen.queryByRole("radio")).toBeNull();
    unmount();

    open([tab(), other]);
    await screen.findByRole("button", { name: "Item 1" });
    fireEvent.click(screen.getByRole("radio", { name: "Others" }));
    expect(await screen.findByRole("button", { name: "Other 1" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Item 1" })).toBeNull();
  });

  it("reads again for what is typed, after the typing stops", async () => {
    const read = vi.fn(async ({ term }: { term: string; page: number }) => ({
      rows: term === "beta" ? [{ id: "b", name: "Beta" }] : items(1, 2),
      hasMore: false,
    }));
    open([tab({ read })]);
    await screen.findByRole("button", { name: "Item 1" });
    fireEvent.change(screen.getByRole("textbox", { name: "Search items" }), {
      target: { value: "  beta " },
    });
    expect(await screen.findByRole("button", { name: "Beta" })).toBeTruthy();
    expect(read).toHaveBeenLastCalledWith({ term: "beta", page: 1 });
  });

  it("loads the next page on 'Load more' and stops when there are no more", async () => {
    const read = vi.fn(async ({ page }: { term: string; page: number }) => ({
      rows: page === 1 ? items(1, 2) : items(3, 4),
      hasMore: page === 1,
    }));
    open([tab({ read })]);
    await screen.findByRole("button", { name: "Item 2" });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("button", { name: "Item 4" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(read).toHaveBeenLastCalledWith({ term: "", page: 2 });
  });

  it("says what an empty list is, and that a search matched nothing", async () => {
    open([tab({ read: async () => ({ rows: [], hasMore: false }), empty: "Nothing here yet." })]);
    expect(await screen.findByText("Nothing here yet.")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Search items" }), {
      target: { value: "zzz" },
    });
    expect(await screen.findByText("Nothing matches.")).toBeTruthy();
  });

  it("says a list failed to load and reads it again on retry", async () => {
    let fail = true;
    open([
      tab({
        what: "the items",
        read: async () => {
          if (fail) throw new Error("down");
          return { rows: items(1, 1), hasMore: false };
        },
      }),
    ]);
    const alert = await screen.findByRole("alert");
    expect(alert).toBeTruthy();
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Item 1" })).toBeTruthy();
  });

  it("leaves the search box out of a list that cannot be searched", async () => {
    open([tab({ searchable: false })]);
    await screen.findByRole("button", { name: "Item 1" });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("speaks the reader's language", async () => {
    setLocale("id");
    open([
      tab({ searchLabel: undefined, read: async () => ({ rows: [], hasMore: false }) }),
      tab({ key: "b", label: "B" }),
    ]);
    expect(await screen.findByText("Tidak ada yang cocok.")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Cari" })).toBeTruthy();
  });

  it("rises from the foot of the screen on a phone", async () => {
    window.matchMedia = ((q: string) =>
      ({
        matches: q.includes("max-width: 639px"),
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        onchange: null,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList) as typeof window.matchMedia;
    open([tab()]);
    await waitFor(() => expect(document.querySelector(".mantine-Drawer-content")).toBeTruthy());
    expect(document.querySelector(".mantine-Modal-content")).toBeNull();
  });
});

describe("RecordPicker taking several rows", () => {
  const offerTab = (over: Partial<RecordPickerTab<OfferRow>> = {}): RecordPickerTab<OfferRow> => ({
    key: "offers",
    label: "Offers",
    searchLabel: "Search offers",
    read: async () => ({ rows: offers(1, 3), hasMore: false }),
    rowKey: (r) => r.id,
    rowLabel: (r) => r.name,
    render: (r) => <RecordCard flat title={r.name} lines={`${r.stock} in stock`} />,
    ...over,
  });
  const many = (props: Partial<Parameters<typeof RecordPicker>[0]> = {}) =>
    show(
      <RecordPicker
        opened
        onClose={() => {}}
        title="Add offers"
        tabs={[offerTab()]}
        multiple={{ onConfirm: () => {} }}
        {...props}
      />,
    );
  const tick = async (name: string) => {
    fireEvent.click(await screen.findByRole("checkbox", { name }));
  };

  it("ticks rows and hands them all over with one button, in the order they were ticked", async () => {
    const onConfirm = vi.fn();
    many({ multiple: { onConfirm } });
    const add = await screen.findByRole("button", { name: "Add" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    await tick("Offer 3");
    await tick("Offer 1");
    expect(screen.getByText("2 chosen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add (2)" }));
    expect(onConfirm).toHaveBeenCalledWith([offers(3, 3)[0], offers(1, 1)[0]]);
  });

  it("unticks a row that is ticked again", async () => {
    many();
    await tick("Offer 2");
    expect(screen.getByText("1 chosen")).toBeTruthy();
    await tick("Offer 2");
    expect(screen.getByText("0 chosen")).toBeTruthy();
  });

  it("keeps the ticks across a search and across tabs", async () => {
    const read = vi.fn(async ({ term }: { term: string; page: number }) => ({
      rows: term === "9" ? offers(9, 9) : offers(1, 2),
      hasMore: false,
    }));
    const other = offerTab({
      key: "more",
      label: "More",
      read: async () => ({ rows: offers(7, 8), hasMore: false }),
    });
    many({ tabs: [offerTab({ read }), other] });
    await tick("Offer 1");
    fireEvent.change(screen.getByRole("textbox", { name: "Search offers" }), {
      target: { value: "9" },
    });
    await tick("Offer 9");
    fireEvent.click(screen.getByRole("radio", { name: "More" }));
    await tick("Offer 8");
    expect(screen.getByText("3 chosen")).toBeTruthy();
  });

  it("shows a row chosen before as ticked and out of reach, and never counts it (isChosen)", async () => {
    many({ multiple: { onConfirm: () => {}, isChosen: (r: OfferRow) => r.id === "o2" } });
    const done = (await screen.findByRole("checkbox", { name: "Offer 2" })) as HTMLInputElement;
    expect(done.checked).toBe(true);
    expect(done.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByText("2 chosen")).toBeTruthy();
  });

  it("ticks every row on screen at once, and unticks them (selectAll)", async () => {
    many();
    const all = await screen.findByRole("checkbox", { name: "Select all" });
    fireEvent.click(all);
    expect(screen.getByText("3 chosen")).toBeTruthy();
    fireEvent.click(all);
    expect(screen.getByText("0 chosen")).toBeTruthy();
  });

  it("leaves out 'Select all' when the product turns it off", async () => {
    many({ multiple: { onConfirm: () => {}, selectAll: false } });
    await screen.findByRole("checkbox", { name: "Offer 1" });
    expect(screen.queryByRole("checkbox", { name: "Select all" })).toBeNull();
  });

  it("stops ticking at the most the product allows, frees a row when one is unticked, and leaves out 'Select all' (max)", async () => {
    const onConfirm = vi.fn();
    many({ multiple: { onConfirm, max: 2 } });
    await tick("Offer 1");
    await tick("Offer 2");
    expect(screen.getByText("2 of 2 chosen")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Offer 3" }) as HTMLInputElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole("checkbox", { name: "Offer 1" }) as HTMLInputElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole("checkbox", { name: "Select all" })).toBeNull();
    await tick("Offer 1");
    expect(screen.getByText("1 of 2 chosen")).toBeTruthy();
    await tick("Offer 3");
    fireEvent.click(screen.getByRole("button", { name: "Add (2)" }));
    expect(onConfirm.mock.calls[0][0].map((r: OfferRow) => r.id)).toEqual(["o2", "o3"]);
  });

  it("does not count a row chosen before towards the most (max with isChosen), and the header cannot tick past it", async () => {
    many({
      multiple: { onConfirm: () => {}, max: 1, isChosen: (r: OfferRow) => r.id === "o2" },
      header: (selection) => (
        <button type="button" onClick={() => selection.select(offers(1, 3))}>
          Take all
        </button>
      ),
    });
    await tick("Offer 1");
    expect((screen.getByRole("checkbox", { name: "Offer 3" }) as HTMLInputElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "Take all" }));
    expect(screen.getByText("1 of 1 chosen")).toBeTruthy();
  });

  it("words the button the product's way (confirmLabel)", async () => {
    many({ multiple: { onConfirm: () => {}, confirmLabel: (n: number) => `Take ${n} offers` } });
    await tick("Offer 1");
    expect(screen.getByRole("button", { name: "Take 1 offers" })).toBeTruthy();
  });

  it("draws the product's own controls over the list, which can tick rows for the person (header)", async () => {
    const onConfirm = vi.fn();
    many({
      multiple: { onConfirm },
      header: (selection) => (
        <button type="button" onClick={() => selection.select(offers(40, 41))}>
          Take offers 40 and 41 ({selection.count})
        </button>
      ),
    });
    await tick("Offer 1");
    fireEvent.click(screen.getByRole("button", { name: "Take offers 40 and 41 (1)" }));
    expect(screen.getByText("3 chosen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add (3)" }));
    expect(onConfirm.mock.calls[0][0].map((r: OfferRow) => r.id)).toEqual(["o1", "o40", "o41"]);
  });

  it("starts again from nothing each time it opens, and Cancel closes it", async () => {
    const onClose = vi.fn();
    const node = (opened: boolean) => (
      <QueryClientProvider client={new QueryClient()}>
        <MantineProvider env="test">
          <RecordPicker
            opened={opened}
            onClose={onClose}
            title="Add offers"
            tabs={[offerTab()]}
            multiple={{ onConfirm: () => {} }}
          />
        </MantineProvider>
      </QueryClientProvider>
    );
    const { rerender } = render(node(true));
    await tick("Offer 1");
    expect(screen.getByText("1 chosen")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    rerender(node(false));
    rerender(node(true));
    await screen.findByRole("checkbox", { name: "Offer 1" });
    expect(screen.getByText("0 chosen")).toBeTruthy();
  });

  it("speaks the reader's language", async () => {
    setLocale("id");
    many();
    await tick("Offer 1");
    expect(screen.getByRole("button", { name: "Tambah (1)" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Pilih semua" })).toBeTruthy();
    expect(screen.getByText("1 dipilih")).toBeTruthy();
  });

  it("still presses a single row when it takes one", async () => {
    const onPick = vi.fn();
    show(<RecordPicker opened onClose={() => {}} title="One" tabs={[offerTab({ onPick })]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Offer 1" }));
    expect(onPick).toHaveBeenCalledWith(offers(1, 1)[0]);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
