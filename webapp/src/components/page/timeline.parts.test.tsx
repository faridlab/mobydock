/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { Locked } from "./Locked";
import { StepBar } from "./StepBar";
import { groupTimeline, Timeline, type TimelineEntry } from "./Timeline";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const show = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

describe("Timeline: richer entries", () => {
  const entries: TimelineEntry[] = [
    { key: "c", title: "Ready", state: "upcoming", at: "About 21 Nov" },
    { key: "b", title: "Packed", state: "current", turn: "self", at: "10:42", actor: "Alex" },
    {
      key: "a",
      title: "Payment received",
      state: "done",
      at: "08:55",
      dateTime: "2026-11-20T08:55:00+07:00",
      amount: "$1,960.00",
      badge: <span>Paid</span>,
    },
  ];

  it("says each state in words and marks the current entry", () => {
    show(<Timeline label="History" entries={entries} />);
    const items = within(screen.getByRole("list", { name: "History" })).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-state"))).toEqual([
      "upcoming",
      "current",
      "done",
    ]);
    expect(items.filter((li) => li.getAttribute("aria-current") === "step")).toHaveLength(1);
    expect(items[1]?.getAttribute("aria-current")).toBe("step");
    expect(items[0]?.textContent).toContain("Upcoming: Ready");
    expect(items[1]?.textContent).toContain("Current: Packed");
    expect(items[2]?.textContent).toContain("Done: Payment received");
  });

  it("names whose move it is only on the current entry", () => {
    show(
      <Timeline
        label="History"
        entries={[
          { key: "x", title: "Waiting", state: "current", turn: "other" },
          { key: "y", title: "Old", state: "done", turn: "self" },
        ]}
      />,
    );
    const [now, old] = screen.getAllByRole("listitem");
    expect(now?.getAttribute("data-turn")).toBe("other");
    expect(old?.hasAttribute("data-turn")).toBe(false);
  });

  it("puts who did it before the time, and the amount and tag with the entry", () => {
    show(<Timeline label="History" entries={entries} />);
    const [, packed, paid] = screen.getAllByRole("listitem");
    expect(packed?.textContent).toContain("Alex · 10:42");
    expect(within(paid as HTMLElement).getByText("$1,960.00")).toBeTruthy();
    expect(within(paid as HTMLElement).getByText("Paid")).toBeTruthy();
    expect(paid?.querySelector("time")?.getAttribute("datetime")).toBe("2026-11-20T08:55:00+07:00");
  });

  it("reads in the language in use", () => {
    setLocale("id");
    show(<Timeline label="Riwayat" entries={entries} />);
    expect(screen.getAllByRole("listitem")[1]?.textContent).toContain("Sekarang: Packed");
  });

  it("draws separators between entries, as items of the list", () => {
    show(
      <Timeline
        label="History"
        entries={[
          { key: "m", divider: "Upcoming" },
          { key: "1", title: "Delivered", state: "upcoming" },
          { key: "n", divider: "Now", now: true },
          { key: "d", divider: "Today" },
          { key: "2", title: "Placed", state: "done" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(5);
    expect(items[0]?.textContent).toBe("Upcoming");
    expect(items[2]?.hasAttribute("data-now")).toBe(true);
    expect(items[0]?.hasAttribute("data-state")).toBe(false);
  });

  it("is a plain list as ever when nothing new is used", () => {
    const { container } = show(
      <Timeline label="History" entries={[{ key: "1", title: "Placed", at: "13 Nov" }]} />,
    );
    const ol = container.querySelector("ol");
    expect(ol?.hasAttribute("data-connector")).toBe(false);
    expect(ol?.hasAttribute("aria-busy")).toBe(false);
    expect(ol?.textContent).toBe("Placed13 Nov");
    expect(container.querySelector("li")?.hasAttribute("data-state")).toBe(false);
    expect(container.querySelector("li")?.hasAttribute("aria-current")).toBe(false);
  });

  it("marks a dotted thread and a loading history", () => {
    const { container } = show(
      <Timeline
        label="History"
        connector="dotted"
        loading
        entries={[{ key: "1", title: "Placed" }]}
      />,
    );
    const ol = container.querySelector("ol");
    expect(ol?.getAttribute("data-connector")).toBe("dotted");
    expect(ol?.getAttribute("aria-busy")).toBe("true");
  });
});

describe("groupTimeline", () => {
  const day = (e: TimelineEntry) => (typeof e.at === "string" ? e.at.slice(0, 6) : null);
  const base: TimelineEntry[] = [
    { key: "1", title: "a", at: "19 Nov 10:00" },
    { key: "2", title: "b", at: "19 Nov 09:00" },
    { key: "3", title: "c", at: "18 Nov 09:00" },
    { key: "4", title: "no time" },
  ];

  it("starts a separator at each change of group, and never reorders", () => {
    const out = groupTimeline(base, day);
    expect(out.map((i) => i.key)).toEqual(["group:19 Nov", "1", "2", "group:18 Nov", "3", "4"]);
    expect(out[0]).toEqual({ key: "group:19 Nov", divider: "19 Nov" });
  });

  it("a group that comes back gets a separator again", () => {
    const out = groupTimeline(
      [
        { key: "1", title: "a", at: "X 1" },
        { key: "2", title: "b", at: "Y 1" },
        { key: "3", title: "c", at: "X 1" },
      ],
      (e) => (e.at as string).slice(0, 1),
      (g) => `g-${g}`,
    );
    expect(out.filter((i) => "divider" in i).length).toBe(3);
  });

  it("is empty for no entries", () => {
    expect(groupTimeline([], day)).toEqual([]);
  });
});

describe("StepBar: per-step states", () => {
  it("says the state the index gives when no step says its own", () => {
    show(
      <StepBar
        label="Progress"
        current={1}
        steps={[
          { key: "a", label: "Paid" },
          { key: "b", label: "Packed" },
          { key: "c", label: "Shipped" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-state"))).toEqual(["done", "current", "todo"]);
    expect(items.map((li) => li.textContent)).toEqual([
      "Paid, done",
      "Packed, current",
      "Shipped, upcoming",
    ]);
  });

  it("says done for a last step the road reached", () => {
    show(
      <StepBar
        label="Progress"
        current={1}
        steps={[
          { key: "a", label: "Paid" },
          { key: "b", label: "Delivered" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items[1]?.getAttribute("data-state")).toBe("done");
    expect(items[1]?.textContent).toBe("Delivered, done");
  });

  it("takes each step's own state, says it in words, and marks a failed one", () => {
    show(
      <StepBar
        label="Progress"
        framed
        compact
        steps={[
          { key: "a", label: "Paid", state: "done" },
          { key: "b", label: "Packed", state: "current" },
          { key: "c", label: "Shipped", state: "upcoming" },
          { key: "d", label: "Delivered", state: "failed" },
        ]}
      />,
    );
    const list = screen.getByRole("list", { name: "Progress" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-state"))).toEqual([
      "done",
      "current",
      "todo",
      "failed",
    ]);
    expect(items[1]?.getAttribute("aria-current")).toBe("step");
    expect(items[1]?.textContent).toBe("Packed, current");
    expect(items[3]?.textContent).toBe("Delivered, failed");
    expect(list.hasAttribute("data-framed")).toBe(true);
    expect(list.hasAttribute("data-compact")).toBe(true);
  });

  it("an explicit last step that is current stays current (the road did not end there)", () => {
    show(
      <StepBar
        label="Progress"
        steps={[
          { key: "a", label: "Paid", state: "done" },
          { key: "b", label: "Shipped", state: "current" },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem")[1]?.getAttribute("data-state")).toBe("current");
  });
});

describe("Locked", () => {
  it("keeps a control in place, switched off and described by the reason", () => {
    show(
      <Locked reason="Only an owner can refund">
        {(lock) => (
          <button type="button" {...lock}>
            Refund
          </button>
        )}
      </Locked>,
    );
    const button = screen.getByRole("button", { name: "Refund" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const id = button.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(document.getElementById(id as string)?.textContent).toBe("Only an owner can refund");
    expect(button.closest("[data-locked]")).not.toBeNull();
  });

  it("says a default reason, in the language in use, when none is given", () => {
    setLocale("id");
    show(<Locked>{(lock) => <button type="button" {...lock} />}</Locked>);
    expect(screen.getByText("Kamu belum punya akses ke sini.")).toBeTruthy();
  });

  it("draws nothing of its own when not locked", () => {
    const { container } = show(
      <Locked locked={false} reason="never shown">
        {(lock) => (
          <button type="button" {...lock}>
            Refund
          </button>
        )}
      </Locked>,
    );
    const button = screen.getByRole("button", { name: "Refund" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText("never shown")).toBeNull();
    expect(container.querySelector("[data-locked]")).toBeNull();
  });

  it("switches off every control of a locked section and puts the reason first", () => {
    show(
      <Locked reason="Payout details are for owners">
        <label>
          Account
          <input defaultValue="123" />
        </label>
        <button type="button">Save</button>
      </Locked>,
    );
    expect((screen.getByLabelText("Account") as HTMLInputElement).matches(":disabled")).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).matches(":disabled"),
    ).toBe(true);
    const fieldset = screen.getByRole("group");
    const reason = document.getElementById(fieldset.getAttribute("aria-describedby") as string);
    expect(reason?.textContent).toBe("Payout details are for owners");
    expect(reason?.compareDocumentPosition(fieldset)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("returns a section as it is when not locked", () => {
    const { container } = show(
      <Locked locked={false}>
        <button type="button">Save</button>
      </Locked>,
    );
    expect(container.querySelector("fieldset")).toBeNull();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});

describe("the colour of where a record stands", () => {
  // Style sheets come back empty under Vitest, so the rule is read from disk, as tokens.test.ts does.
  const sheet = readFileSync(path.join(import.meta.dirname, "parts.module.css"), "utf8");

  it("reads --bb-current and its halo, falling back to today's ink ring and accent", () => {
    expect(sheet).toContain("border-color: var(--bb-current, var(--bb-ink));");
    expect(sheet).toContain("box-shadow: 0 0 0 3px var(--bb-current-wash, var(--bb-chip));");
    expect(sheet).toContain("background: var(--bb-current, var(--bb-accent));");
    expect(sheet).toContain("color: var(--bb-current-ink, var(--bb-accent));");
  });
});
