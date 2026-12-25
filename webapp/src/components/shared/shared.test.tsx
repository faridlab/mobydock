import { Button, MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { resetTimezone, setTimezone } from "@/lib/format";
import { setLocale } from "@/lib/i18n";
import { useTabBarHolds } from "@/shell/tabBar";
import {
  addChips,
  Card,
  CardSkeleton,
  ChipInput,
  CopyField,
  DateTimeInput,
  EmptyState,
  FormSkeleton,
  fromZonedPicker,
  LoadError,
  NumberWithUnit,
  PAGE_WIDTH,
  Page,
  PageHeading,
  ReadOnlyScope,
  type Row,
  RowSkeleton,
  RowsEditor,
  StatusPill,
  StickyActionBar,
  splitChips,
  toZonedPicker,
} from "./index";

afterEach(() => {
  cleanup();
  resetTimezone();
  vi.restoreAllMocks();
});

const show = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

/** Answer `(max-width: Npx)` queries for a window `width` px wide, as a browser would. */
function setWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    return {
      matches: max ? width <= Number(max[1]) : false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    };
  }) as unknown as typeof window.matchMedia;
}

describe("DateTimeInput", () => {
  beforeEach(() => setTimezone("Asia/Jakarta"));

  function Harness({ start }: { start: string | null }) {
    const [at, setAt] = useState<string | null>(start);
    return (
      <MantineProvider env="test">
        <DateTimeInput label="Starts" value={at} onChange={setAt} />
        <output data-testid="held">{String(at)}</output>
      </MantineProvider>
    );
  }
  /** The picker's button, which shows the formatted value. */
  const field = () => screen.getByRole("button", { name: "Starts" });
  const held = () => screen.getByTestId("held").textContent;

  it("is Mantine's date-time picker, showing a UTC instant as the store's time with the zone inside", () => {
    render(<Harness start="2026-11-19T03:00:00.000Z" />);
    expect(field().textContent).toBe("19 Nov 2026, 10:00");
    expect(
      field().closest(".mantine-DateTimePicker-root, .mantine-InputWrapper-root"),
    ).not.toBeNull();
    const zone = screen.getByText("WIB");
    expect(zone.getAttribute("title")).toBe("Time zone Asia/Jakarta");
    // Inside the field, not under it.
    expect(zone.closest("[data-position='right']")).not.toBeNull();
  });

  it("round trips: a day picked in the calendar keeps the store's time and goes out as UTC", () => {
    render(<Harness start="2026-11-19T03:00:00.000Z" />);
    fireEvent.click(field());
    const dropdown = screen.getByRole("dialog");
    const day = within(dropdown)
      .getAllByRole("button")
      .find((b) => b.textContent === "21" && !b.hasAttribute("data-outside")) as HTMLElement;
    fireEvent.click(day);
    // 21 November, 10:00 in Jakarta is 03:00 UTC.
    expect(held()).toBe("2026-11-21T03:00:00.000Z");
    expect(field().textContent).toBe("21 Nov 2026, 10:00");
  });

  it("converts both ways through the store's zone", () => {
    expect(toZonedPicker("2026-11-19T03:00:00.000Z")).toBe("2026-11-19 10:00:00");
    expect(fromZonedPicker("2026-11-19 12:30:00")).toBe("2026-11-19T05:30:00.000Z");
    // The instant it commits shows again as the time that was picked.
    expect(toZonedPicker(fromZonedPicker("2026-03-08 23:15:00"))).toBe("2026-03-08 23:15:00");
    expect(toZonedPicker(null)).toBeNull();
    expect(fromZonedPicker(null)).toBeNull();
  });

  it("gives null when cleared", () => {
    render(<Harness start="2026-11-19T03:00:00.000Z" />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(held()).toBe("null");
  });

  it("reads in another zone and says so: Makassar is WITA, Jayapura is WIT, Los Angeles is PST", () => {
    setTimezone("Asia/Makassar");
    const { unmount } = render(<Harness start="2026-11-19T03:00:00.000Z" />);
    expect(field().textContent).toBe("19 Nov 2026, 11:00");
    expect(screen.getByText("WITA")).toBeTruthy();
    unmount();
    setTimezone("Asia/Jayapura");
    render(<Harness start="2026-11-19T03:00:00.000Z" />);
    expect(field().textContent).toBe("19 Nov 2026, 12:00");
    expect(screen.getByText("WIT")).toBeTruthy();
    cleanup();
    setTimezone("America/Los_Angeles");
    render(<Harness start="2026-11-19T03:00:00.000Z" />);
    expect(field().textContent).toBe("18 Nov 2026, 19:00");
    expect(screen.getByText("PST")).toBeTruthy();
  });

  it("follows the parent when it sets another instant", () => {
    const { rerender } = show(<DateTimeInput label="Starts" value={null} onChange={() => {}} />);
    rerender(
      <MantineProvider>
        <DateTimeInput label="Starts" value="2026-11-19T03:00:00Z" onChange={() => {}} />
      </MantineProvider>,
    );
    expect(field().textContent).toBe("19 Nov 2026, 10:00");
  });
});

describe("CopyField", () => {
  const clipboard = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  afterEach(() => Reflect.deleteProperty(navigator, "clipboard"));

  it("is read-only and shows the value", () => {
    show(<CopyField label="Webhook" value="https://example.test/hook" />);
    const input = screen.getByLabelText("Webhook") as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe("https://example.test/hook");
  });

  it("copies through the clipboard and says Copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard(writeText);
    show(<CopyField value="sk_live_123" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    expect(writeText).toHaveBeenCalledWith("sk_live_123");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("falls back to selecting the text when there is no clipboard", async () => {
    Reflect.deleteProperty(navigator, "clipboard");
    show(<CopyField label="Key" value="sk_live_123" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy Key" }));
    });
    const input = screen.getByLabelText("Key") as HTMLInputElement;
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("sk_live_123".length);
    expect(screen.getByText("The text is selected. Press Ctrl+C to copy it.")).toBeTruthy();
  });

  it("falls back the same way when the clipboard refuses", async () => {
    clipboard(() => Promise.reject(new Error("denied")));
    show(<CopyField label="Key" value="abc" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy Key" }));
    });
    expect(screen.getByText("The text is selected. Press Ctrl+C to copy it.")).toBeTruthy();
  });

  it("copies from the selection when the browser can", async () => {
    Reflect.deleteProperty(navigator, "clipboard");
    document.execCommand = vi.fn().mockReturnValue(true);
    show(<CopyField value="abc" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    });
    expect(document.execCommand).toHaveBeenCalledWith("copy");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    // biome-ignore lint/suspicious/noExplicitAny: removing the stub this test added
    delete (document as any).execCommand;
  });
});

describe("RowsEditor", () => {
  const columns = [
    { key: "bank", label: "Bank", placeholder: "BCA" },
    { key: "number", label: "Account number", inputMode: "numeric" as const },
  ];
  function Harness({ start = [] as Row[], max }: { start?: Row[]; max?: number }) {
    const [rows, setRows] = useState<Row[]>(start);
    return (
      <MantineProvider>
        <RowsEditor
          columns={columns}
          rows={rows}
          onChange={setRows}
          what="bank account"
          addLabel="Add bank account"
          max={max}
          errors={{ "1.number": "Digits only" }}
        />
        <output data-testid="rows">{JSON.stringify(rows)}</output>
      </MantineProvider>
    );
  }
  const rows = () => JSON.parse(screen.getByTestId("rows").textContent ?? "[]") as Row[];

  it("says so while there are no rows, and adds a blank one", () => {
    render(<Harness />);
    expect(screen.getByText("Nothing added yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add bank account" }));
    expect(rows()).toEqual([{ bank: "", number: "" }]);
    expect(screen.queryByText("Nothing added yet.")).toBeNull();
  });

  it("edits a cell and keeps the others", () => {
    render(<Harness start={[{ bank: "BCA", number: "1" }]} />);
    fireEvent.change(screen.getByLabelText("Account number 1"), { target: { value: "123" } });
    expect(rows()).toEqual([{ bank: "BCA", number: "123" }]);
  });

  it("removes the row whose button is pressed, by a button named for it", () => {
    render(
      <Harness
        start={[
          { bank: "BCA", number: "1" },
          { bank: "BNI", number: "2" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove bank account 1" }));
    expect(rows()).toEqual([{ bank: "BNI", number: "2" }]);
  });

  it("stops offering Add at the most rows allowed", () => {
    render(<Harness start={[{ bank: "BCA", number: "1" }]} max={1} />);
    expect(screen.queryByRole("button", { name: "Add bank account" })).toBeNull();
  });

  it("shows a cell's error under that cell", () => {
    render(
      <Harness
        start={[
          { bank: "BCA", number: "1" },
          { bank: "BNI", number: "x" },
        ]}
      />,
    );
    expect(screen.getByText("Digits only")).toBeTruthy();
  });

  it("puts the fields of every row on one grid with the column tracks the columns ask for", () => {
    const { container } = show(
      <RowsEditor
        columns={[
          { key: "a", label: "A", width: "2fr" },
          { key: "b", label: "B" },
        ]}
        rows={[{ a: "", b: "" }]}
        onChange={() => {}}
        what="row"
      />,
    );
    const cells = container.querySelector("[style*='--cols']") as HTMLElement;
    expect(cells.style.getPropertyValue("--cols")).toBe("2fr minmax(0, 1fr)");
  });
});

describe("RowsEditor, read-only", () => {
  const columns = [
    { key: "bank", label: "Bank" },
    { key: "number", label: "Account number" },
  ];
  const start = [{ bank: "BCA", number: "1" }];
  const edit = (props: { readOnly?: boolean }) => (
    <RowsEditor
      columns={columns}
      rows={start}
      onChange={() => {}}
      what="bank account"
      addLabel="Add bank account"
      {...props}
    />
  );

  it("shows the rows with fields that are off, and no Add or Remove button", () => {
    show(edit({ readOnly: true }));
    expect((screen.getByLabelText("Account number 1") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Add bank account" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove bank account 1" })).toBeNull();
    expect(screen.getByDisplayValue("BCA")).toBeTruthy();
  });

  it("follows the nearest read-only scope when it is not told", () => {
    show(<ReadOnlyScope readOnly>{edit({})}</ReadOnlyScope>);
    expect(screen.queryByRole("button", { name: "Add bank account" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove bank account 1" })).toBeNull();
    cleanup();
    show(<ReadOnlyScope readOnly={false}>{edit({})}</ReadOnlyScope>);
    expect(screen.getByRole("button", { name: "Add bank account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove bank account 1" })).toBeTruthy();
  });

  it("is editable, with both buttons, when nothing says read-only", () => {
    show(edit({}));
    expect((screen.getByLabelText("Account number 1") as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Add bank account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove bank account 1" })).toBeTruthy();
  });
});

describe("ChipInput", () => {
  function Harness({ start = [] as string[], max }: { start?: string[]; max?: number }) {
    const [chips, setChips] = useState<string[]>(start);
    return (
      <MantineProvider>
        <ChipInput label="Tags" value={chips} onChange={setChips} maxItems={max} />
        <output data-testid="chips">{JSON.stringify(chips)}</output>
      </MantineProvider>
    );
  }
  const chips = () => JSON.parse(screen.getByTestId("chips").textContent ?? "[]") as string[];
  const input = () => screen.getByLabelText("Tags", { selector: "input" }) as HTMLInputElement;
  const typeIn = (text: string) => fireEvent.change(input(), { target: { value: text } });

  it("adds what is typed on Enter, and clears the field", () => {
    render(<Harness />);
    typeIn("red");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(chips()).toEqual(["red"]);
    expect(input().value).toBe("");
  });

  it("adds on a comma, from the key or from the text a keyboard typed", () => {
    render(<Harness />);
    typeIn("red");
    fireEvent.keyDown(input(), { key: "," });
    typeIn("blue,");
    expect(chips()).toEqual(["red", "blue"]);
  });

  it("removes the last chip on Backspace in the empty field, but not while there is text", () => {
    render(<Harness start={["red", "blue"]} />);
    typeIn("gr");
    fireEvent.keyDown(input(), { key: "Backspace" });
    expect(chips()).toEqual(["red", "blue"]);
    typeIn("");
    fireEvent.keyDown(input(), { key: "Backspace" });
    expect(chips()).toEqual(["red"]);
  });

  it("splits a pasted comma list into chips", () => {
    render(<Harness start={["red"]} />);
    fireEvent.paste(input(), { clipboardData: { getData: () => "blue, green,red ,  ,black" } });
    expect(chips()).toEqual(["red", "blue", "green", "black"]);
  });

  it("leaves a pasted single value to land in the field as typed", () => {
    render(<Harness />);
    const notPrevented = fireEvent.paste(input(), { clipboardData: { getData: () => "navy" } });
    expect(notPrevented).toBe(true);
    expect(chips()).toEqual([]);
  });

  it("adds a half-typed value when the field is left", () => {
    render(<Harness />);
    typeIn("teal");
    fireEvent.blur(input());
    expect(chips()).toEqual(["teal"]);
  });

  it("removes a chip by its button, named for it", () => {
    render(<Harness start={["red", "blue"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove red" }));
    expect(chips()).toEqual(["blue"]);
  });

  it("ignores repeats in any case and stops at the most allowed", () => {
    render(<Harness start={["Red"]} max={2} />);
    typeIn("red");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(chips()).toEqual(["Red"]);
    typeIn("blue");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(chips()).toEqual(["Red", "blue"]);
    expect(input().disabled).toBe(true);
  });

  it("renders chips as draggable items when reorderable", () => {
    show(<ChipInput label="Tags" value={["a", "b"]} onChange={() => {}} reorderable />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(document.querySelectorAll("[data-sort-handle]")).toHaveLength(2);
  });

  it("has pure helpers that agree with the keys", () => {
    expect(splitChips("a, b;c\nd,,")).toEqual(["a", "b", "c", "d"]);
    expect(addChips(["a"], ["A", "b", "c"], 2)).toEqual(["a", "b"]);
  });
});

describe("EmptyState", () => {
  it("sizes to its container: a capped, centred column, never the width of a table", () => {
    show(<EmptyState title="No orders yet" body="Orders appear here." />);
    const frame = screen.getByText("No orders yet").parentElement as HTMLElement;
    expect(frame.getAttribute("data-size")).toBe("default");
    expect(frame.className).toMatch(/empty/);
  });

  it("has a compact form for cards and drawers", () => {
    show(<EmptyState compact title="No notes" />);
    const frame = screen.getByText("No notes").parentElement as HTMLElement;
    expect(frame.getAttribute("data-size")).toBe("compact");
  });

  it("shows the one primary action", () => {
    show(<EmptyState title="No orders yet" action={<Button>Share the store</Button>} />);
    expect(screen.getByRole("button", { name: "Share the store" })).toBeTruthy();
  });
});

describe("StickyActionBar", () => {
  const bar = () =>
    show(
      <StickyActionBar
        primary={{ label: "Save changes", onClick: vi.fn() }}
        secondary={{ label: "Cancel", onClick: vi.fn() }}
        more={[{ label: "Delete draft", onClick: vi.fn() }]}
        summary="3 changes"
      />,
    );

  it("is pinned to the foot of a phone, with the primary action as the big pill", () => {
    setWidth(375);
    const { container } = bar();
    const root = container.querySelector("[data-mode]") as HTMLElement;
    expect(root.getAttribute("data-mode")).toBe("sticky");
    expect(screen.getByRole("button", { name: "Save changes" }).className).toMatch(/primary/);
    expect(screen.getByRole("button", { name: "More actions" })).toBeTruthy();
  });

  it("holds the phone's tab bar away while a pinned bar shows, and lets it go with the bar", () => {
    setWidth(375);
    useTabBarHolds.setState({ holds: {} });
    const { unmount } = show(<StickyActionBar pinned primary={{ label: "Save" }} />);
    expect(Object.keys(useTabBarHolds.getState().holds)).toHaveLength(1);
    unmount();
    expect(Object.keys(useTabBarHolds.getState().holds)).toHaveLength(0);
  });

  it("leaves the tab bar alone for a bar that is not pinned, and on a wide screen", () => {
    setWidth(375);
    useTabBarHolds.setState({ holds: {} });
    show(<StickyActionBar primary={{ label: "Save" }} />);
    expect(Object.keys(useTabBarHolds.getState().holds)).toHaveLength(0);
    cleanup();
    setWidth(1280);
    show(<StickyActionBar pinned primary={{ label: "Save" }} />);
    expect(Object.keys(useTabBarHolds.getState().holds)).toHaveLength(0);
  });

  it("sits inline on a wide screen", () => {
    setWidth(1280);
    const { container } = bar();
    expect((container.querySelector("[data-mode]") as HTMLElement).getAttribute("data-mode")).toBe(
      "inline",
    );
  });

  it("switches at 640px", () => {
    setWidth(639);
    const phone = bar();
    expect(phone.container.querySelector("[data-mode='sticky']")).not.toBeNull();
    cleanup();
    setWidth(640);
    const wide = bar();
    expect(wide.container.querySelector("[data-mode='inline']")).not.toBeNull();
  });

  describe("by its own width", () => {
    /** jsdom lays nothing out: every element says it is `width` px wide. */
    const own = (width: number) =>
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        width,
        height: 40,
        top: 0,
        left: 0,
        right: width,
        bottom: 40,
        x: 0,
        y: 0,
        toJSON() {},
      });
    const root = (container: HTMLElement) => container.querySelector("[data-mode]") as HTMLElement;

    it("stacks the summary over the buttons when the bar has under 560px, whatever the window", () => {
      setWidth(1280);
      own(430);
      const { container } = bar();
      expect(root(container).getAttribute("data-narrow")).toBe("true");
      expect(root(container).getAttribute("data-mode")).toBe("inline");
    });

    it("keeps one row from 560px of its own room", () => {
      setWidth(1280);
      own(560);
      const { container } = bar();
      expect(root(container).hasAttribute("data-narrow")).toBe(false);
    });

    it("reads an unmeasured bar as wide", () => {
      setWidth(1280);
      own(0);
      const { container } = bar();
      expect(root(container).hasAttribute("data-narrow")).toBe(false);
    });

    it("leaves a phone to its own pinned layout", () => {
      setWidth(375);
      own(343);
      const { container } = bar();
      expect(root(container).hasAttribute("data-narrow")).toBe(false);
      expect(root(container).getAttribute("data-mode")).toBe("sticky");
    });
  });

  it("runs the primary action, and a disabled one does not", () => {
    setWidth(1280);
    const onClick = vi.fn();
    show(<StickyActionBar primary={{ label: "Save", onClick }} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    cleanup();
    show(<StickyActionBar primary={{ label: "Save", onClick, disabled: true }} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("opens the more menu and runs its item", async () => {
    setWidth(375);
    const onClick = vi.fn();
    show(
      <StickyActionBar primary={{ label: "Save" }} more={[{ label: "Delete draft", onClick }]} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete draft" }));
    expect(onClick).toHaveBeenCalled();
  });

  it("reads in Indonesian", () => {
    setWidth(375);
    setLocale("id");
    show(
      <StickyActionBar primary={{ label: "Simpan" }} more={[{ label: "x", onClick: vi.fn() }]} />,
    );
    expect(screen.getByRole("button", { name: "Aksi lainnya" })).toBeTruthy();
  });
});

describe("Page, PageHeading and Card", () => {
  it("opens a page with one title, a subtitle, a back slot and actions on the right", () => {
    show(
      <PageHeading
        title="Order 1042"
        sub="Placed today"
        back={<a href="/orders">Orders</a>}
        actions={<Button>Pack</Button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Order 1042" })).toBeTruthy();
    expect(screen.getByText("Placed today")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Orders" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pack" })).toBeTruthy();
  });

  it("keeps a page to one of the width tokens", () => {
    const { container } = show(
      <Page title="Settings" width="form">
        <p>body</p>
      </Page>,
    );
    expect(
      (container.querySelector("[data-width]") as HTMLElement).getAttribute("data-width"),
    ).toBe("form");
    expect(PAGE_WIDTH.form).toBe("var(--bb-page-form)");
  });

  it("gives a card its header, body and foot", () => {
    show(
      <Card
        title="Shipping"
        description="Where parcels go from."
        actions={<Button>Edit</Button>}
        footer={<Button>Save</Button>}
      >
        <p>Body</p>
      </Card>,
    );
    const card = screen
      .getByRole("heading", { level: 2, name: "Shipping" })
      .closest("section") as HTMLElement;
    expect(within(card).getByText("Where parcels go from.")).toBeTruthy();
    expect(within(card).getByText("Body")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Save" })).toBeTruthy();
  });
});

describe("loading and failing", () => {
  it("stands in for a card, rows and a form as busy statuses", () => {
    show(
      <>
        <CardSkeleton label="Loading card" />
        <RowSkeleton rows={3} label="Loading rows" />
        <FormSkeleton fields={2} label="Loading form" />
      </>,
    );
    for (const name of ["Loading card", "Loading rows", "Loading form"]) {
      expect(screen.getByRole("status", { name }).getAttribute("aria-busy")).toBe("true");
    }
    expect(
      screen
        .getByRole("status", { name: "Loading rows" })
        .querySelectorAll(".mantine-Skeleton-root"),
    ).toHaveLength(12);
  });

  it("says what failed and retries on the button", () => {
    const retry = vi.fn();
    show(<LoadError error={new Error("boom")} what="the orders" onRetry={retry} />);
    expect(screen.getByText("We couldn't load the orders")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("is a calm neutral card, not a red alert", () => {
    const { container } = show(<LoadError error={new Error("boom")} what="the orders" />);
    const card = screen.getByRole("alert");
    // The one Card (a section with the card's class), with an icon tile and no Mantine Alert.
    expect(card.tagName).toBe("SECTION");
    expect(card.hasAttribute("data-load-error")).toBe(true);
    expect(card.querySelector("svg")).not.toBeNull();
    expect(container.querySelector(".mantine-Alert-root")).toBeNull();
    expect(card.outerHTML).not.toMatch(/--mantine-color-red|var\(--bb-bad\)/);
    // No retry handler, no button; the raw text waits behind "Show details".
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByText("boom")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    expect(screen.getByText("boom")).toBeTruthy();
  });

  it("says a record that is gone is gone, with no Try again to wait on", () => {
    show(
      <LoadError
        error={new ApiError(404, "No query results")}
        what="this product"
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText("This was deleted or never existed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    // The raw message is still there for support.
    expect(screen.getByRole("button", { name: "Show details" })).toBeTruthy();
  });

  it("says Coba lagi in Indonesian", () => {
    setLocale("id");
    try {
      show(<LoadError error={new Error("boom")} what="pesanan" onRetry={() => {}} />);
      expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
    } finally {
      setLocale("en");
    }
  });
});

describe("StatusPill", () => {
  it("is a dot and a word, in the tone the state has", () => {
    const { container } = show(<StatusPill status="Paid" />);
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(container.querySelector("[aria-hidden]")).not.toBeNull();
  });

  it("shows a label other than the stored value and keeps the value's tone", () => {
    const { container } = show(<StatusPill status="cancelled" label="Dibatalkan" />);
    expect(screen.getByText("Dibatalkan")).toBeTruthy();
    const pill = screen.getByText("Dibatalkan") as HTMLElement;
    expect(pill.style.color).toBe("var(--bb-bad)");
    expect(container.textContent).not.toContain("cancelled");
  });
});

describe("NumberWithUnit", () => {
  function Harness() {
    const [grams, setGrams] = useState<number | null>(6000);
    return (
      <MantineProvider>
        <NumberWithUnit
          label="Weight"
          unit="g"
          value={grams}
          onChange={setGrams}
          hint={grams === null ? undefined : `= ${grams / 1000} kg`}
        />
        <output data-testid="held">{String(grams)}</output>
      </MantineProvider>
    );
  }

  it("shows the unit at the right, thousands separated, and a hint under it", () => {
    render(<Harness />);
    expect((screen.getByLabelText("Weight") as HTMLInputElement).value).toBe("6,000");
    expect(screen.getByText("g")).toBeTruthy();
    expect(screen.getByText("= 6 kg")).toBeTruthy();
  });

  it("holds a number, and null when emptied", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Weight"), { target: { value: "2500" } });
    expect(screen.getByTestId("held").textContent).toBe("2500");
    expect(screen.getByText("= 2.5 kg")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Weight"), { target: { value: "" } });
    expect(screen.getByTestId("held").textContent).toBe("null");
  });
});
