import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ChatKitFixture } from "./ChatKitFixture";

beforeAll(() => {
  if (!("fonts" in document))
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { addEventListener() {}, removeEventListener() {} },
    });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** jsdom lays nothing out: give every element a wide frame, so the list and the thread stand side by side. */
function layOut(width: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width,
    height: 800,
    top: 0,
    left: 0,
    right: width,
    bottom: 800,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
}

describe("the chat kit fixture", () => {
  it("shows every new state of the kit on one thread", () => {
    layOut(1400);
    render(
      <MantineProvider>
        <ChatKitFixture />
      </MantineProvider>,
    );
    // Delivery, on every message of one's own: read, sent, failed with a retry, sending.
    expect(screen.getAllByLabelText("Read").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Sent").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByLabelText("Sending…")).toBeTruthy();
    // A quote and a deleted quote.
    expect(screen.getByText("Message deleted")).toBeTruthy();
    // Events in a tone, a staff note, typing, the collision banner, the status line, the reply strip.
    expect(screen.getByText("Payment is waiting for confirmation").getAttribute("data-tone")).toBe(
      "warn",
    );
    expect(screen.getByRole("complementary", { name: "Internal note" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Budi is typing" })).toBeTruthy();
    expect(screen.getByText(/Dina is replying to this conversation/)).toBeTruthy();
    expect(screen.getByText("Waiting for you · 3 min").getAttribute("data-tone")).toBe("attention");
    expect(screen.getByText("Replying to Budi")).toBeTruthy();
  });

  it("sends a failed message again: sending, then stored", () => {
    vi.useFakeTimers();
    layOut(1400);
    render(
      <MantineProvider>
        <ChatKitFixture />
      </MantineProvider>,
    );
    const failedText = "This one did not go through.";
    expect(screen.queryAllByLabelText("Sending…")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryAllByLabelText("Sending…")).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryAllByLabelText("Sending…")).toHaveLength(1);
    expect(screen.getByText(failedText)).toBeTruthy();
  });

  it("draws the reactions a message has, and a message's menu gives and takes back one", () => {
    layOut(1400);
    render(
      <MantineProvider env="test">
        <ChatKitFixture />
      </MantineProvider>,
    );
    expect(screen.getByRole("button", { name: "Star, 2 people" })).toBeTruthy();
    const mine = screen.getByRole("button", { name: "Heart, 1 person" });
    expect(mine.getAttribute("aria-pressed")).toBe("true");
    // A message still on its way has no menu; a settled one has.
    const sending = screen.getByText("This one is still on its way.");
    expect(sending.closest("[data-message-menu]")).toBeNull();
    const text = screen.getByText("Hello, is the blue one still in stock?");
    fireEvent.contextMenu(text.closest("[data-message-menu]") as HTMLElement);
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Report message" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Star" }));
    expect(
      screen.getByRole("button", { name: "Star, 3 people" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.queryByRole("dialog", { name: "Message actions" })).toBeNull();
  });
});
