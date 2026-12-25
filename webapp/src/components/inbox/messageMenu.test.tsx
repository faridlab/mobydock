import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, type Mock, vi } from "vitest";
import { LONG_PRESS_MS } from "@/components/datatable/longPress";
import { setLocale } from "@/lib/i18n";
import { Bubble, type BubbleMenu, type ReactionOption, type ReactionPillData } from "../shared";

afterEach(() => {
  cleanup();
  setLocale("en");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const show = (node: ReactNode) => render(<MantineProvider env="test">{node}</MantineProvider>);

// Invented reactions: the kit has none, the screen passes its own set.
const SET: ReactionOption[] = [
  { id: "a", label: "Alpha", glyph: <i data-glyph="a" /> },
  { id: "b", label: "Beta", glyph: <i data-glyph="b" /> },
  { id: "c", label: "Gamma", glyph: <i data-glyph="c" /> },
];

interface Spies {
  onSelect: Mock<() => void>;
  onReact: Mock<(id: string) => void>;
}

function menuOf(spies: Spies, extra: Partial<BubbleMenu> = {}): BubbleMenu {
  return {
    preview: "A short preview",
    reactions: { options: SET, mine: "b", onReact: spies.onReact },
    items: [
      { id: "one", label: "First move", onSelect: spies.onSelect },
      { id: "two", label: "Second move", onSelect: () => {}, danger: true },
      { id: "three", label: "Third move", onSelect: () => {}, disabled: true },
    ],
    ...extra,
  };
}

const spies = (): Spies => ({ onSelect: vi.fn(), onReact: vi.fn() });
const target = () => screen.getByText("Hello there").closest("[data-message-menu]") as HTMLElement;
const dropdown = () => screen.queryByRole("dialog", { name: "Message actions" });

describe("the message menu", () => {
  it("draws no menu and no button on a bubble given none, or given nothing to show", () => {
    show(
      <>
        <Bubble side="start">Hello there</Bubble>
        <Bubble side="start" menu={{ items: [] }}>
          Empty menu
        </Bubble>
      </>,
    );
    expect(document.querySelector("[data-message-menu]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Message actions" })).toBeNull();
  });

  it("opens on a right click and says where the page's own menu is not wanted", () => {
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    expect(dropdown()).toBeNull();
    const notPrevented = fireEvent.contextMenu(target());
    expect(notPrevented).toBe(false);
    expect(dropdown()).toBeTruthy();
    expect(screen.getByText("A short preview")).toBeTruthy();
  });

  it("opens on Shift+F10 and on the Menu key, from the focused button", () => {
    show(
      <Bubble side="end" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    const button = screen.getByRole("button", { name: "Message actions" });
    button.focus();
    fireEvent.keyDown(button, { key: "F10", shiftKey: true });
    expect(dropdown()).toBeTruthy();
    cleanup();

    show(
      <Bubble side="end" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Message actions" }), {
      key: "ContextMenu",
    });
    expect(dropdown()).toBeTruthy();
  });

  it("ignores a plain F10 and other keys", () => {
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    const button = screen.getByRole("button", { name: "Message actions" });
    fireEvent.keyDown(button, { key: "F10" });
    fireEvent.keyDown(button, { key: "Enter", shiftKey: true });
    expect(dropdown()).toBeNull();
  });

  it("opens from the visible button and reports its state", () => {
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    const button = screen.getByRole("button", { name: "Message actions" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(dropdown()).toBeTruthy();
  });

  it("opens on a long press with a finger, not with a mouse, and not after a scroll-like drift", () => {
    vi.useFakeTimers();
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    const finger = { pointerType: "touch", clientX: 10, clientY: 10 };

    fireEvent.pointerDown(target(), { pointerType: "mouse", clientX: 10, clientY: 10 });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    expect(dropdown()).toBeNull();

    fireEvent.pointerDown(target(), finger);
    fireEvent.pointerMove(target(), { ...finger, clientY: 80 });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    expect(dropdown()).toBeNull();

    fireEvent.pointerDown(target(), finger);
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS - 50);
    });
    expect(dropdown()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(dropdown()).toBeTruthy();
  });

  it("closes on Escape and gives focus back to the button it came from", async () => {
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    const button = screen.getByRole("button", { name: "Message actions" });
    button.focus();
    fireEvent.keyDown(button, { key: "F10", shiftKey: true });
    const first = await screen.findByRole("button", { name: "Alpha" });
    await waitFor(() => expect(dropdown()?.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(first, { key: "Escape" });
    await waitFor(() => expect(dropdown()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("runs a row's action and closes", () => {
    const spy = spies();
    show(
      <Bubble side="start" menu={menuOf(spy)}>
        Hello there
      </Bubble>,
    );
    fireEvent.contextMenu(target());
    fireEvent.click(screen.getByRole("button", { name: "First move" }));
    expect(spy.onSelect).toHaveBeenCalledTimes(1);
    expect(dropdown()).toBeNull();
  });

  it("marks a danger row and leaves a disabled row inert", () => {
    const run = vi.fn();
    show(
      <Bubble
        side="start"
        menu={{
          items: [
            { id: "x", label: "Risky", onSelect: () => {}, danger: true },
            { id: "y", label: "Off", onSelect: run, disabled: true },
          ],
        }}
      >
        Hello there
      </Bubble>,
    );
    fireEvent.contextMenu(target());
    expect(screen.getByRole("button", { name: "Risky" }).hasAttribute("data-danger")).toBe(true);
    const off = screen.getByRole("button", { name: "Off" }) as HTMLButtonElement;
    expect(off.disabled).toBe(true);
    fireEvent.click(off);
    expect(run).not.toHaveBeenCalled();
  });

  it("can be controlled by the screen, so only one menu is open at a time", () => {
    function Two() {
      const [open, setOpen] = useState<string | null>(null);
      return (
        <>
          {["One", "Two"].map((name) => (
            <Bubble
              key={name}
              side="start"
              menu={{
                ...menuOf(spies()),
                label: `Menu of ${name}`,
                opened: open === name,
                onOpenChange: (next) => setOpen(next ? name : null),
              }}
            >
              {name}
            </Bubble>
          ))}
        </>
      );
    }
    show(<Two />);
    fireEvent.contextMenu(screen.getByText("One").closest("[data-message-menu]") as HTMLElement);
    expect(screen.queryByRole("dialog", { name: "Menu of One" })).toBeTruthy();
    fireEvent.contextMenu(screen.getByText("Two").closest("[data-message-menu]") as HTMLElement);
    expect(screen.queryByRole("dialog", { name: "Menu of One" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Menu of Two" })).toBeTruthy();
  });

  it("words its button and menu in Indonesian", () => {
    setLocale("id");
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    expect(screen.getByRole("button", { name: "Aksi pesan" })).toBeTruthy();
  });
});

describe("the reaction bar", () => {
  it("draws the screen's set, marks the reader's own, and draws none of its own", () => {
    show(
      <Bubble side="start" menu={menuOf(spies())}>
        Hello there
      </Bubble>,
    );
    fireEvent.contextMenu(target());
    const bar = screen.getByRole("toolbar", { name: "Reactions" });
    const buttons = [...bar.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    expect(bar.querySelectorAll("[data-glyph]")).toHaveLength(3);
  });

  it("calls onReact with the id and closes", () => {
    const spy = spies();
    show(
      <Bubble side="start" menu={menuOf(spy)}>
        Hello there
      </Bubble>,
    );
    fireEvent.contextMenu(target());
    fireEvent.click(screen.getByRole("button", { name: "Gamma" }));
    expect(spy.onReact).toHaveBeenCalledWith("c");
    expect(dropdown()).toBeNull();
  });

  it("draws no bar when the screen passes none, and no rows when it passes no items", () => {
    show(
      <Bubble side="start" menu={{ items: [{ id: "x", label: "Only row", onSelect: () => {} }] }}>
        Hello there
      </Bubble>,
    );
    fireEvent.contextMenu(target());
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Only row" })).toBeTruthy();
    cleanup();

    show(
      <Bubble side="start" menu={{ reactions: { options: SET, onReact: () => {} } }}>
        Hello there
      </Bubble>,
    );
    fireEvent.contextMenu(target());
    expect(screen.getByRole("toolbar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "First move" })).toBeNull();
  });
});

describe("reaction pills", () => {
  const PILLS: ReactionPillData[] = [
    { ...(SET[0] as ReactionOption), count: 3, mine: false },
    { ...(SET[1] as ReactionOption), count: 1, mine: true },
  ];

  it("draws a pill per reaction with its count, and marks the reader's own", () => {
    show(
      <Bubble side="start" reactions={PILLS} onReaction={() => {}}>
        Hello there
      </Bubble>,
    );
    const pills = [...document.querySelectorAll<HTMLButtonElement>("[data-reactions] button")];
    expect(pills.map((p) => p.textContent)).toEqual(["3", "1"]);
    expect(pills.map((p) => p.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    expect(pills[0]?.querySelector("[data-glyph='a']")).toBeTruthy();
    // The catalogue words the name, with the reaction and a plural count.
    expect(pills.map((p) => p.getAttribute("aria-label"))).toEqual([
      "Alpha, 3 people",
      "Beta, 1 person",
    ]);
  });

  it("calls onReaction with the pressed pill's id", () => {
    const onReaction = vi.fn();
    show(
      <Bubble side="end" reactions={PILLS} onReaction={onReaction}>
        Hello there
      </Bubble>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Beta, 1 person" }));
    expect(onReaction).toHaveBeenCalledWith("b");
  });

  it("lets the screen word a pill", () => {
    show(
      <Bubble
        side="start"
        reactions={PILLS}
        onReaction={() => {}}
        reactionLabel={(r) => `${r.count}x ${r.label}${r.mine ? " (you)" : ""}`}
      >
        Hello there
      </Bubble>,
    );
    expect(screen.getByRole("button", { name: "1x Beta (you)" })).toBeTruthy();
  });

  it("words a pill in Indonesian", () => {
    setLocale("id");
    show(
      <Bubble side="start" reactions={PILLS} onReaction={() => {}}>
        Hello there
      </Bubble>,
    );
    expect(screen.getByRole("button", { name: "Alpha, 3 orang" })).toBeTruthy();
  });

  it("draws nothing when there are no reactions, and leaves the bubble as it was", () => {
    show(
      <>
        <Bubble side="start" reactions={[]}>
          Hello there
        </Bubble>
        <Bubble side="start">Plain</Bubble>
      </>,
    );
    expect(document.querySelector("[data-reactions]")).toBeNull();
  });

  it("cannot be pressed without an onReaction", () => {
    show(
      <Bubble side="start" reactions={PILLS}>
        Hello there
      </Bubble>,
    );
    expect(
      (screen.getByRole("button", { name: "Alpha, 3 people" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
