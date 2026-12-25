import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetTimezone, setTimezone } from "@/lib/format";
import { setLocale } from "@/lib/i18n";
import { CAMPAIGN_NOW, type ChatRow, chat } from "@/test/fixtures";
import { type ConversationItem, ConversationList, type ConversationListProps } from "../shared";
import { conversationTime } from "./conversationTime";

afterEach(() => {
  cleanup();
  resetTimezone();
  setLocale("en");
});

const show = (node: ReactNode) => render(<MantineProvider env="test">{node}</MantineProvider>);

const itemOf = (c: ChatRow): ConversationItem => ({
  id: c.id,
  name: c.customer,
  time: conversationTime(c.last_message_at, new Date(CAMPAIGN_NOW)),
  preview: c.last_message,
  unread: c.unread,
});

const chats = [
  chat({ id: "k1", customer: "Ayu Lestari", unread: 3 }),
  chat({
    id: "k2",
    customer: "Budi Santoso",
    last_message: "Thanks!",
    last_message_at: "2026-11-21T03:00:00Z",
  }),
];

const list = (props: Partial<ConversationListProps> = {}) => (
  <ConversationList items={chats.map(itemOf)} onSelect={() => {}} {...props} />
);

describe("conversationTime", () => {
  const now = new Date("2026-11-19T04:00:00Z");
  it("says the time today, Yesterday, the weekday in the week, then the date", () => {
    setTimezone("Asia/Jakarta");
    expect(conversationTime("2026-11-19T03:05:00Z", now)).toBe("10:05");
    expect(conversationTime("2026-11-18T03:05:00Z", now)).toBe("Yesterday");
    expect(conversationTime("2026-11-16T03:05:00Z", now)).toBe("Mon");
    expect(conversationTime("2026-11-10T03:05:00Z", now)).toBe("10 Nov");
    expect(conversationTime("2025-12-30T03:05:00Z", now)).toBe("30/12/25");
    expect(conversationTime(null, now)).toBe("");
  });

  it("reads the day in the store's zone and speaks the language in use", () => {
    setTimezone("Asia/Jakarta");
    setLocale("id");
    // 17:30 UTC on the 18th is already the 19th in Jakarta.
    expect(conversationTime("2026-11-18T17:30:00Z", now)).toBe("00:30");
    expect(conversationTime("2026-11-18T03:05:00Z", now)).toBe("Kemarin");
  });
});

describe("ConversationList", () => {
  it("draws a row for each conversation: who, when, the last message and the unread count", () => {
    setTimezone("Asia/Jakarta");
    show(list());
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Ayu Lestari")).toBeTruthy();
    expect(within(rows[0]).getByText("Is it still in stock?")).toBeTruthy();
    expect(within(rows[0]).getByText("10:00")).toBeTruthy();
    expect(within(rows[0]).getByText("3")).toBeTruthy();
    expect(within(rows[0]).getByText("3 unread")).toBeTruthy();
    expect(within(rows[1]).getByText("Yesterday")).toBeTruthy();
    expect(rows[0].hasAttribute("data-unread")).toBe(true);
    expect(rows[1].hasAttribute("data-unread")).toBe(false);
    expect(screen.getByRole("listbox", { name: "Conversations" })).toBeTruthy();
  });

  it("caps a long unread count at 99+", () => {
    show(
      <ConversationList
        items={[{ id: "x", name: "X", preview: "…", unread: 240 }]}
        onSelect={() => {}}
      />,
    );
    expect(screen.getByText("99+")).toBeTruthy();
  });

  it("marks the open conversation and reports a choice", () => {
    const onSelect = vi.fn();
    show(list({ selected: "k2", onSelect }));
    const rows = screen.getAllByRole("option");
    expect(rows[1].getAttribute("aria-selected")).toBe("true");
    expect(rows[0].getAttribute("aria-selected")).toBe("false");
    fireEvent.click(rows[0]);
    expect(onSelect).toHaveBeenCalledWith("k1");
  });

  it("speaks the reader's language by default", () => {
    setLocale("id");
    show(list({ failed: true, onRetry: () => {} }));
    expect(screen.getByText("Percakapan tidak bisa dimuat")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
  });

  describe("states", () => {
    it("shows the shape of the rows while loading", () => {
      show(list({ loading: true }));
      expect(screen.getByRole("status", { name: "Loading conversations" })).toBeTruthy();
      expect(screen.queryByRole("option")).toBeNull();
    });

    it("says it failed and tries again", () => {
      const onRetry = vi.fn();
      show(list({ failed: true, onRetry }));
      expect(screen.getByText("The conversations could not be loaded")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(onRetry).toHaveBeenCalled();
    });

    it("says nothing matches a search, and clears it", () => {
      const onChange = vi.fn();
      show(list({ items: [], search: { value: "zzz", onChange } }));
      expect(screen.getByText("No conversation matches")).toBeTruthy();
      fireEvent.click(screen.getAllByRole("button", { name: "Clear search" })[0]);
      expect(onChange).toHaveBeenCalledWith("");
    });

    it("says there is none at all, or that this tab is empty", () => {
      const { rerender } = show(list({ items: [], everEmpty: true }));
      expect(screen.getByText("No conversations yet")).toBeTruthy();
      rerender(
        <MantineProvider env="test">
          {list({ items: [], emptyTab: "Nothing waits for you" })}
        </MantineProvider>,
      );
      expect(screen.getByText("Nothing waits for you")).toBeTruthy();
    });

    it("offers more while there is more", () => {
      const onMore = vi.fn();
      show(list({ hasMore: true, onMore }));
      fireEvent.click(screen.getByRole("button", { name: "Load more" }));
      expect(onMore).toHaveBeenCalled();
    });
  });

  describe("search and tabs", () => {
    it("draws a search box only when asked, and reports typing", () => {
      const { rerender } = show(list());
      expect(screen.queryByRole("textbox")).toBeNull();
      const onChange = vi.fn();
      rerender(
        <MantineProvider env="test">{list({ search: { value: "", onChange } })}</MantineProvider>,
      );
      fireEvent.change(screen.getByRole("textbox", { name: "Search conversations" }), {
        target: { value: "ayu" },
      });
      expect(onChange).toHaveBeenCalledWith("ayu");
    });

    it("draws the tabs with their counts, and reports a choice", () => {
      function Tabs() {
        const [tab, setTab] = useState("all");
        return list({
          tabs: {
            value: tab,
            onChange: setTab,
            items: [
              { id: "waiting", label: "Waiting", count: 4, attention: true },
              { id: "all", label: "All" },
            ],
          },
        });
      }
      show(<Tabs />);
      expect(screen.getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
      fireEvent.click(screen.getByRole("tab", { name: /Waiting/ }));
      expect(screen.getByRole("tab", { name: /Waiting/ }).getAttribute("aria-selected")).toBe(
        "true",
      );
    });
  });

  describe("extension points", () => {
    it("takes a product's own lines on a row: before the name, under it, before the preview", () => {
      const row: ConversationItem = {
        ...itemOf(chat({ customer: "Citra", phone: "0812" })),
        nameLead: <span data-testid="pin">pinned</span>,
        meta: "0812",
        previewLead: "Closed · ",
      };
      show(<ConversationList items={[row]} onSelect={() => {}} />);
      const option = screen.getByRole("option");
      expect(within(option).getByTestId("pin")).toBeTruthy();
      expect(within(option).getByText("0812")).toBeTruthy();
      expect(within(option).getByText("Closed ·")).toBeTruthy();
    });

    it("takes a product's words for the heading, the states and the unread line (labels)", () => {
      show(
        list({
          loading: false,
          failed: true,
          labels: {
            title: "Inbox",
            failed: "Chats failed",
            retry: "Again",
            unread: (n) => `${n} waiting`,
          },
          titleAside: "12",
          onRetry: () => {},
        }),
      );
      expect(screen.getByRole("heading", { name: /Inbox/ })).toBeTruthy();
      expect(screen.getByText("12")).toBeTruthy();
      expect(screen.getByText("Chats failed")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Again" })).toBeTruthy();
      cleanup();
      show(list({ labels: { unread: (n) => `${n} waiting` } }));
      expect(screen.getByText("3 waiting")).toBeTruthy();
    });

    it("takes a product's own empty and failed views", () => {
      show(list({ items: [], empty: <p>Our own empty view</p> }));
      expect(screen.getByText("Our own empty view")).toBeTruthy();
      cleanup();
      show(list({ failed: true, failure: <p>Our own failure</p> }));
      expect(screen.getByText("Our own failure")).toBeTruthy();
      expect(screen.queryByText("The conversations could not be loaded")).toBeNull();
    });
  });
});
