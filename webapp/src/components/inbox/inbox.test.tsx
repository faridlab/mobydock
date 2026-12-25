import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { resetTimezone, setTimezone } from "@/lib/format";
import { setLocale } from "@/lib/i18n";
import { viewportBox } from "@/lib/useVisualViewport";
import {
  BottomSheet,
  Bubble,
  Composer,
  composerKey,
  DayDivider,
  dayLabel,
  groupByDay,
  isAtEnd,
  isEarlierPage,
  MASTER_DETAIL_STACK_BELOW,
  MASTER_DETAIL_WIDTHS,
  MasterDetail,
  masterDetailLayout,
  onNewItems,
  replaceSlash,
  SLASH_QUERY_MAX,
  Stars,
  SuggestionList,
  slashQuery,
  stepActive,
  ThreadView,
  useMasterDetail,
} from "../shared";

afterEach(() => {
  cleanup();
  resetTimezone();
  setLocale("en");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

/** jsdom lays nothing out: give every element this width. */
function layOut(width: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width,
    height: 600,
    top: 0,
    left: 0,
    right: width,
    bottom: 600,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

describe("the master-detail layout", () => {
  const { list, detailMin, context } = MASTER_DETAIL_WIDTHS;

  it("stacks under its own phone width, puts all three side by side where the side pane fits, else two", () => {
    expect(masterDetailLayout(375)).toBe("stacked");
    expect(masterDetailLayout(MASTER_DETAIL_STACK_BELOW - 1)).toBe("stacked");
    expect(masterDetailLayout(MASTER_DETAIL_STACK_BELOW)).toBe("two");
    expect(masterDetailLayout(list + detailMin + context - 1)).toBe("two");
    expect(masterDetailLayout(list + detailMin + context)).toBe("three");
    // Not measured yet: side by side, never a phone layer that flashes away.
    expect(masterDetailLayout(0)).toBe("two");
  });

  function Frame({
    detail = true,
    open = true,
  }: {
    detail?: boolean;
    /** Undefined leaves it to the frame. */
    open?: boolean | "auto";
  }) {
    const [contextOpen, setContextOpen] = useState<boolean | undefined>(
      open === "auto" ? undefined : open,
    );
    return (
      <MasterDetail
        list={<p>The list</p>}
        detail={detail ? <Item /> : null}
        empty={<p>Pick one</p>}
        context={<p>About it</p>}
        contextTitle="Details"
        contextOpen={contextOpen}
        onContextOpenChange={setContextOpen}
        onBack={() => {}}
      />
    );
  }
  function Item() {
    const { layout, back } = useMasterDetail();
    return (
      <p>
        The item, {layout}
        {back ? " with a way back" : ""}
      </p>
    );
  }

  it("shows the list and the item side by side on a wide screen, with the empty state until one is chosen", () => {
    layOut(1400);
    const { rerender } = show(<Frame detail={false} />);
    expect(screen.getByText("The list")).toBeTruthy();
    expect(screen.getByText("Pick one")).toBeTruthy();
    expect(screen.queryByText("About it")).toBeNull();

    rerender(
      <MantineProvider>
        <Frame />
      </MantineProvider>,
    );
    expect(screen.getByText("The item, three")).toBeTruthy();
    // Room enough: the side pane stands beside the item.
    const side = screen.getByRole("complementary", { name: "Details" });
    expect(within(side).getByText("About it")).toBeTruthy();
  });

  it("left to itself, shows the side pane beside the item where it fits and keeps it closed where it would cover it", () => {
    layOut(1400);
    show(<Frame open="auto" />);
    expect(screen.getByRole("complementary", { name: "Details" })).toBeTruthy();
    cleanup();
    layOut(900);
    show(<Frame open="auto" />);
    expect(screen.queryByRole("complementary", { name: "Details" })).toBeNull();
  });

  it("lays the side pane over the item where it does not fit, and closes it with Escape", () => {
    layOut(900);
    show(<Frame />);
    expect(screen.getByText("The item, two")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Details" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Details" })).toBeNull();
  });

  it("on a phone shows the list alone, then the item alone in a layer with a way back, the list kept underneath", () => {
    layOut(375);
    const { container, rerender } = show(<Frame detail={false} open={false} />);
    expect(screen.getByText("The list")).toBeTruthy();
    expect(screen.queryByText("Pick one")).toBeNull();
    expect(container.querySelector("[data-layer]")).toBeNull();

    rerender(
      <MantineProvider>
        <Frame open={false} />
      </MantineProvider>,
    );
    expect(screen.getByText("The item, stacked with a way back")).toBeTruthy();
    expect(container.querySelector("[data-layer]")).not.toBeNull();
    // Still mounted, hidden: the way back finds it where it was.
    expect(screen.getByText("The list").closest("section")?.hasAttribute("data-hidden")).toBe(true);
  });
});

describe("a thread", () => {
  const now = new Date("2026-11-19T05:00:00Z"); // 12:00 in Jakarta

  it("names its days in the store's zone: today, yesterday, a date this year and one before", () => {
    setTimezone("Asia/Jakarta");
    expect(dayLabel("2026-11-19T01:00:00Z", now)).toBe("Today");
    // 23:30 on the 18th in Jakarta, though the 18th in UTC as well.
    expect(dayLabel("2026-11-18T16:30:00Z", now)).toBe("Yesterday");
    // 18:00 UTC on the 18th is already the 19th in Jakarta.
    expect(dayLabel("2026-11-18T18:00:00Z", now)).toBe("Today");
    expect(dayLabel("2026-11-13T03:00:00Z", now)).toBe("13 Nov");
    expect(dayLabel("2025-12-31T03:00:00Z", now)).toBe("31 Dec 2025");

    setLocale("id");
    expect(dayLabel("2026-11-19T01:00:00Z", now)).toBe("Hari ini");
    expect(dayLabel("2026-11-18T03:00:00Z", now)).toBe("Kemarin");
  });

  it("splits its items into days, in the order given", () => {
    setTimezone("Asia/Jakarta");
    const items = [
      { id: "a", at: "2026-11-18T03:00:00Z" },
      { id: "b", at: "2026-11-18T09:00:00Z" },
      { id: "c", at: "2026-11-19T01:00:00Z" },
    ];
    const days = groupByDay(items, (i) => i.at, now);
    expect(days.map((d) => [d.label, d.items.map((i) => i.id)])).toEqual([
      ["Yesterday", ["a", "b"]],
      ["Today", ["c"]],
    ]);
  });

  it("follows new items at the end, counts them while the reader is up the thread, and always goes to the first load", () => {
    expect(isAtEnd({ scrollHeight: 1000, scrollTop: 560, clientHeight: 400 })).toBe(true);
    expect(isAtEnd({ scrollHeight: 1000, scrollTop: 400, clientHeight: 400 })).toBe(false);

    expect(onNewItems(0, 12, false, 0)).toEqual({ follow: true, unseen: 0 });
    expect(onNewItems(12, 13, true, 0)).toEqual({ follow: true, unseen: 0 });
    expect(onNewItems(12, 14, false, 1)).toEqual({ follow: false, unseen: 3 });
    // The reader's own message is always followed.
    expect(onNewItems(12, 13, false, 2, true)).toEqual({ follow: true, unseen: 0 });
    expect(onNewItems(12, 12, false, 2)).toEqual({ follow: false, unseen: 2 });
  });

  it("shows how many new messages wait below while the reader is up the thread, and goes down to them", () => {
    const metrics = { scrollHeight: 2000, scrollTop: 0, clientHeight: 400 };
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      () => metrics.scrollHeight,
    );
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
      () => metrics.clientHeight,
    );
    const items = (n: number) =>
      Array.from({ length: n }, (_, i) => `Message ${i}`).map((text) => (
        <Bubble key={text} side="start">
          {text}
        </Bubble>
      ));
    const { rerender } = show(
      <ThreadView count={5} label="Messages">
        {items(5)}
      </ThreadView>,
    );
    const log = screen.getByRole("log", { name: "Messages" });
    // The first load went to the end.
    expect(log.scrollTop).toBe(2000);

    // The reader scrolls up, then two messages arrive.
    log.scrollTop = 200;
    fireEvent.scroll(log);
    rerender(
      <MantineProvider>
        <ThreadView count={7} label="Messages">
          {items(7)}
        </ThreadView>
      </MantineProvider>,
    );
    const pill = screen.getByRole("button", { name: /2 new messages/ });
    expect(log.scrollTop).toBe(200);

    act(() => fireEvent.click(pill));
    expect(screen.queryByRole("button", { name: /new message/ })).toBeNull();
  });

  it("tells an older page added at the top from new messages at the end", () => {
    expect(isEarlierPage(30, 60, "m30", "m30")).toBe(true);
    expect(isEarlierPage(30, 31, "m30", "m31")).toBe(false);
    // The first load is never an older page, and without a newest id there is no telling.
    expect(isEarlierPage(0, 30, undefined, "m30")).toBe(false);
    expect(isEarlierPage(30, 60, undefined, undefined)).toBe(false);
  });

  it("loads earlier messages from the button or on reaching the top, keeping the reader's place", () => {
    const metrics = { scrollHeight: 1000, clientHeight: 400 };
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      () => metrics.scrollHeight,
    );
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
      () => metrics.clientHeight,
    );
    const items = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => `Message ${from + i}`).map((text) => (
        <Bubble key={text} side="start">
          {text}
        </Bubble>
      ));
    const load = vi.fn();
    const view = (from: number, loading = false) => (
      <MantineProvider>
        <ThreadView
          count={10 - from}
          newestKey="m9"
          hasEarlier
          loadingEarlier={loading}
          onLoadEarlier={load}
          label="Messages"
        >
          {items(from, 10)}
        </ThreadView>
      </MantineProvider>
    );
    const { rerender } = render(view(5));
    const log = screen.getByRole("log", { name: "Messages" });
    expect(log.scrollTop).toBe(1000);

    fireEvent.click(screen.getByRole("button", { name: "Earlier messages" }));
    expect(load).toHaveBeenCalledTimes(1);
    log.scrollTop = 40;
    fireEvent.scroll(log);
    expect(load).toHaveBeenCalledTimes(2);

    // While it loads, neither the button nor the top asks again.
    rerender(view(5, true));
    expect(
      screen.getByRole("button", { name: "Loading earlier messages…" }).hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.scroll(log);
    expect(load).toHaveBeenCalledTimes(2);

    // Five earlier messages go in above: the thread moves down by what they added and counts nothing new.
    metrics.scrollHeight = 1600;
    rerender(view(0));
    expect(log.scrollTop).toBe(640);
    expect(screen.queryByRole("button", { name: /new message/ })).toBeNull();
  });

  it("draws the reader's own messages at the end side and a day between runs", () => {
    show(
      <>
        <DayDivider label="Today" />
        <Bubble side="end" meta="10:24">
          Ready to ship
        </Bubble>
      </>,
    );
    expect(screen.getByText("Today")).toBeTruthy();
    expect(
      screen.getByText("Ready to ship").closest("[data-side]")?.getAttribute("data-side"),
    ).toBe("end");
  });
});

describe("the composer's keys", () => {
  it("sends on Enter, starts a line on Shift+Enter, and leaves an input method's Enter alone", () => {
    expect(composerKey({ key: "Enter" })).toBe("send");
    expect(composerKey({ key: "Enter", shiftKey: true })).toBe("newline");
    expect(composerKey({ key: "Enter", altKey: true })).toBe("newline");
    expect(composerKey({ key: "Enter", isComposing: true })).toBeNull();
    expect(composerKey({ key: "a" })).toBeNull();
  });

  it("reads a '/' query on the caret's line only", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/ongk")).toBe("ongk");
    expect(slashQuery("Halo\n/ter")).toBe("ter");
    expect(slashQuery("Halo /ter")).toBeNull();
    expect(slashQuery("/ongkir\nHalo", 7)).toBe("ongkir");
    expect(slashQuery("/ongkir\nHalo")).toBeNull();
    expect(slashQuery(`/${"x".repeat(SLASH_QUERY_MAX + 1)}`)).toBeNull();
  });

  it("puts a picked text in place of the '/query' and the caret after it", () => {
    expect(replaceSlash("Halo\n/ter", 9, "Terima kasih")).toEqual({
      text: "Halo\nTerima kasih",
      caret: 17,
    });
    expect(replaceSlash("/x and more", 2, "Hi")).toEqual({ text: "Hi and more", caret: 2 });
  });

  it("moves a keyboard choice round the list", () => {
    expect(stepActive(-1, 3, 1)).toBe(0);
    expect(stepActive(-1, 3, -1)).toBe(2);
    expect(stepActive(2, 3, 1)).toBe(0);
    expect(stepActive(0, 3, -1)).toBe(2);
    expect(stepActive(0, 0, 1)).toBe(-1);
  });
});

describe("the composer", () => {
  // The growing box listens for web fonts loading; jsdom has no font set.
  beforeAll(() => {
    if (!("fonts" in document))
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: { addEventListener() {}, removeEventListener() {} },
      });
  });

  function Box({
    onSend,
    onSlash,
    initial = "",
  }: {
    onSend: () => void;
    onSlash?: (q: string | null) => void;
    initial?: string;
  }) {
    const [value, setValue] = useState(initial);
    return (
      <Composer
        value={value}
        onChange={setValue}
        onSend={onSend}
        label="Reply"
        onSlash={onSlash}
        maxLength={4000}
        counterFrom={3800}
      />
    );
  }

  it("sends on Enter, not on Shift+Enter, and not when there is nothing to send", () => {
    const onSend = vi.fn();
    show(<Box onSend={onSend} />);
    const box = screen.getByRole("textbox", { name: "Reply" });

    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(box, { target: { value: "Halo" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it("tells the screen what follows a '/' at the start of a line, and when it stops", () => {
    const onSlash = vi.fn();
    show(<Box onSend={() => {}} onSlash={onSlash} />);
    const box = screen.getByRole("textbox", { name: "Reply" });
    fireEvent.change(box, { target: { value: "/ong", selectionStart: 4 } });
    expect(onSlash).toHaveBeenLastCalledWith("ong");
    fireEvent.change(box, { target: { value: "ong", selectionStart: 3 } });
    expect(onSlash).toHaveBeenLastCalledWith(null);
  });

  it("counts the characters only once the text nears the limit", () => {
    show(<Box onSend={() => {}} initial={"x".repeat(3799)} />);
    expect(screen.queryByText(/\/4[.,]?000/)).toBeNull();
    cleanup();
    show(<Box onSend={() => {}} initial={"x".repeat(3800)} />);
    expect(screen.getByText(/3[.,]?800\/4[.,]?000/)).toBeTruthy();
  });

  it("lists suggestions with the keyboard's choice marked, and picks one on press", () => {
    const onPick = vi.fn();
    show(
      <SuggestionList
        label="Saved replies"
        items={[
          { id: "1", title: "Thanks", detail: "Thank you for ordering" },
          { id: "2", title: "Shipping", detail: "We ship every weekday" },
        ]}
        active={1}
        onActiveChange={() => {}}
        onPick={onPick}
      />,
    );
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    fireEvent.click(options[0]);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }));
  });
});

describe("small parts", () => {
  it("draws a rating as stars and reads it out", () => {
    const { container } = show(<Stars value={3.6} />);
    expect(screen.getByRole("img", { name: "4 of 5 stars" })).toBeTruthy();
    expect(container.querySelector("[data-stars]")?.getAttribute("data-stars")).toBe("4");
  });

  it("reads the visible page's box off the visual viewport, and nothing without one", () => {
    expect(viewportBox({ offsetTop: 120.4, height: 380.6 })).toEqual({ top: 120, height: 381 });
    expect(viewportBox({ offsetTop: -3, height: 600 })).toEqual({ top: 0, height: 600 });
    expect(viewportBox(null)).toBeNull();
  });

  it("opens a bottom sheet with its title and what it holds", () => {
    show(
      <BottomSheet opened onClose={() => {}} title="Buyer">
        <p>Budi</p>
      </BottomSheet>,
    );
    expect(screen.getByText("Buyer")).toBeTruthy();
    expect(screen.getByText("Budi")).toBeTruthy();
  });
});
