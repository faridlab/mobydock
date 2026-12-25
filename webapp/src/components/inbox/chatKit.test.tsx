import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import {
  Bubble,
  CollisionBanner,
  Composer,
  PaneHeader,
  PaneTitle,
  StaffNote,
  ThreadNotice,
  ThreadView,
  Typing,
} from "../shared";

afterEach(() => {
  cleanup();
  setLocale("en");
  vi.restoreAllMocks();
});

const show = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);
const bubbleOf = (text: string) => screen.getByText(text).closest("[data-side]") as HTMLElement;
const row = (text: string) => bubbleOf(text).parentElement as HTMLElement;

describe("Bubble, today's behaviour", () => {
  it("draws no delivery mark, quote, run position or failure line unless asked", () => {
    show(
      <Bubble side="end" meta="10:24">
        Plain
      </Bubble>,
    );
    const r = row("Plain");
    expect(r.getAttribute("data-delivery")).toBeNull();
    expect(r.getAttribute("data-position")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByLabelText("Sent")).toBeNull();
    expect(screen.queryByLabelText("Read")).toBeNull();
  });

  it("still draws one tick for seen=false and two for seen=true, and none on the other party's side", () => {
    show(
      <>
        <Bubble side="end" seen={false}>
          One
        </Bubble>
        <Bubble side="end" seen>
          Two
        </Bubble>
        <Bubble side="start" seen>
          Theirs
        </Bubble>
      </>,
    );
    expect(row("One").querySelector('[aria-label="Sent"]')).toBeTruthy();
    expect(row("Two").querySelector('[aria-label="Read"]')).toBeTruthy();
    expect(row("Theirs").querySelector('[aria-label="Read"]')).toBeNull();
    expect(row("Theirs").querySelector('[aria-label="Sent"]')).toBeNull();
  });
});

describe("Bubble delivery states", () => {
  it("shows a clock and dims a message that is sending", () => {
    show(
      <Bubble side="end" delivery="sending">
        Going out
      </Bubble>,
    );
    expect(row("Going out").getAttribute("data-delivery")).toBe("sending");
    expect(row("Going out").querySelector('[aria-label="Sending…"]')).toBeTruthy();
  });

  it("shows sent and read as one and two ticks, and `delivery` wins over `seen`", () => {
    show(
      <>
        <Bubble side="end" delivery="sent" seen>
          Sent one
        </Bubble>
        <Bubble side="end" delivery="read" seen={false}>
          Read one
        </Bubble>
      </>,
    );
    expect(row("Sent one").querySelector('[aria-label="Sent"]')).toBeTruthy();
    expect(row("Read one").querySelector('[aria-label="Read"]')).toBeTruthy();
  });

  it("keeps a failed message, says it was not sent and tries again on the button", () => {
    const onRetry = vi.fn();
    show(
      <Bubble side="end" delivery="failed" onRetry={onRetry}>
        Did not go
      </Bubble>,
    );
    expect(row("Did not go").getAttribute("data-delivery")).toBe("failed");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Not sent.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("offers no retry button when no retry is given", () => {
    show(
      <Bubble side="end" delivery="failed">
        Did not go
      </Bubble>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("ignores a delivery state on the other party's bubble", () => {
    show(
      <Bubble side="start" delivery="failed">
        Theirs
      </Bubble>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(row("Theirs").getAttribute("data-delivery")).toBeNull();
  });

  it("says the same in Indonesian", () => {
    setLocale("id");
    show(
      <Bubble side="end" delivery="failed" onRetry={() => {}}>
        Gagal
      </Bubble>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Belum terkirim.");
    expect(screen.getByRole("button", { name: "Coba lagi" })).toBeTruthy();
  });
});

describe("Bubble quote and runs", () => {
  it("quotes the message it answers, with who wrote it", () => {
    show(
      <Bubble side="end" quote={{ from: "Budi", text: "Is it in stock?" }}>
        Yes
      </Bubble>,
    );
    const b = bubbleOf("Yes");
    expect(b.textContent).toContain("Budi");
    expect(b.textContent).toContain("Is it in stock?");
    expect(screen.queryByRole("button", { name: /Go to the message/ })).toBeNull();
  });

  it("replaces the line of a deleted quoted message", () => {
    show(
      <Bubble side="start" quote={{ from: "Budi", text: "secret", deleted: true }}>
        Reply
      </Bubble>,
    );
    expect(bubbleOf("Reply").textContent).toContain("Message deleted");
    expect(bubbleOf("Reply").textContent).not.toContain("secret");
  });

  it("makes the quote a button to the original when it has a click", () => {
    const onClick = vi.fn();
    show(
      <Bubble side="start" quote={{ from: "Budi", text: "Hello", onClick }}>
        Hi
      </Bubble>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Go to the message from Budi" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("marks its place in a run for the style sheet", () => {
    show(
      <>
        <Bubble side="start" position="first">
          A
        </Bubble>
        <Bubble side="start" position="mid">
          B
        </Bubble>
        <Bubble side="start" position="last">
          C
        </Bubble>
      </>,
    );
    expect(["A", "B", "C"].map((t) => row(t).getAttribute("data-position"))).toEqual([
      "first",
      "mid",
      "last",
    ]);
  });
});

describe("ThreadNotice", () => {
  it("is the same quiet line without a tone or icon", () => {
    show(<ThreadNotice>The chat was closed</ThreadNotice>);
    const notice = screen.getByText("The chat was closed");
    expect(notice.children).toHaveLength(0);
    expect(notice.getAttribute("data-tone")).toBeNull();
    expect(notice.getAttribute("data-icon")).toBeNull();
    expect(notice.querySelector("span")).toBeNull();
  });

  it("takes a tone's colours and leads with an icon", () => {
    show(
      <ThreadNotice tone="warn" icon={<svg data-testid="ico" />}>
        Payment failed
      </ThreadNotice>,
    );
    const notice = screen.getByText("Payment failed").parentElement as HTMLElement;
    expect(notice.getAttribute("data-tone")).toBe("warn");
    expect(notice.style.getPropertyValue("--tone-fg")).toBe("var(--bb-warn)");
    expect(notice.style.getPropertyValue("--tone-bg")).toBe("var(--bb-warn-wash)");
    expect(screen.getByTestId("ico")).toBeTruthy();
    expect(notice.textContent).toBe("Payment failed");
  });
});

describe("Typing, StaffNote and CollisionBanner", () => {
  it("names who is typing for assistive technology", () => {
    show(<Typing who="Budi" />);
    expect(screen.getByRole("status", { name: "Budi is typing" })).toBeTruthy();
  });

  it("marks a staff note as internal, with its author and time", () => {
    show(
      <StaffNote author="Dina" time="10:30">
        Call the buyer back
      </StaffNote>,
    );
    const note = screen.getByRole("complementary", { name: "Internal note" });
    expect(note.textContent).toContain("Only your team sees this");
    expect(note.textContent).toContain("Dina · 10:30");
    expect(note.textContent).toContain("Call the buyer back");
  });

  it("lets a product word the staff note itself", () => {
    show(
      <StaffNote label="Team memo" hint="Not shared">
        x
      </StaffNote>,
    );
    const note = screen.getByRole("complementary", { name: "Team memo" });
    expect(note.textContent).toContain("Not shared");
  });

  it("says who is answering, in the singular and the plural, and carries an action", () => {
    const onTake = vi.fn();
    show(
      <>
        <CollisionBanner
          who="Dina"
          action={
            <button type="button" onClick={onTake}>
              Take over
            </button>
          }
        />
        <CollisionBanner who="Dina and Budi" count={2} />
      </>,
    );
    const lines = screen.getAllByRole("status").map((s) => s.textContent);
    expect(lines[0]).toContain("Dina is replying to this conversation");
    expect(lines[1]).toBe("Dina and Budi are replying to this conversation");
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    expect(onTake).toHaveBeenCalledTimes(1);
  });

  it("pins a banner over the thread without scrolling it", () => {
    show(
      <ThreadView count={1} label="Messages" banner={<CollisionBanner who="Dina" />}>
        <Bubble side="start">Hi</Bubble>
      </ThreadView>,
    );
    const log = screen.getByRole("log");
    expect(log.contains(screen.getByText(/Dina is replying/))).toBe(false);
    expect(screen.getByText("Hi")).toBeTruthy();
  });

  it("draws no banner slot when none is given", () => {
    const { container } = show(
      <ThreadView count={0} label="Messages">
        <p>empty</p>
      </ThreadView>,
    );
    expect(container.querySelector("[data-collision]")).toBeNull();
  });
});

describe("PaneTitle", () => {
  it("shows the name alone, as before, and a status line with a dot for a tone", () => {
    show(
      <>
        <PaneHeader>
          <PaneTitle title="Budi" />
        </PaneHeader>
        <PaneHeader>
          <PaneTitle title="Dina" status="Waiting for you" tone="attention" />
        </PaneHeader>
        <PaneHeader>
          <PaneTitle title="Eko" status="Last seen 10:00" />
        </PaneHeader>
      </>,
    );
    expect(document.querySelectorAll("[data-status]")).toHaveLength(2);
    const attention = screen.getByText("Waiting for you");
    expect(attention.getAttribute("data-tone")).toBe("attention");
    expect(attention.querySelector("i")).toBeTruthy();
    const plain = screen.getByText("Last seen 10:00");
    expect(plain.getAttribute("data-tone")).toBe("plain");
    expect(plain.querySelector("i")).toBeNull();
  });
});

describe("Composer reply strip and off reason", () => {
  beforeAll(() => {
    if (!("fonts" in document))
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: { addEventListener() {}, removeEventListener() {} },
      });
  });

  function Box(props: Partial<Parameters<typeof Composer>[0]>) {
    const [value, setValue] = useState("");
    return (
      <Composer value={value} onChange={setValue} onSend={() => {}} label="Reply" {...props} />
    );
  }

  it("draws no strip and no reason by default", () => {
    const { container } = show(<Box />);
    expect(container.querySelector("[data-reply]")).toBeNull();
    expect(container.querySelector("[data-off]")).toBeNull();
  });

  it("shows who is answered and cancels the reply", () => {
    const onCancel = vi.fn();
    show(<Box reply={{ from: "Budi", text: "Is it in stock?", onCancel }} />);
    expect(screen.getByText("Replying to Budi")).toBeTruthy();
    expect(screen.getByText("Is it in stock?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel reply" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("says why one cannot write, only while the box is off", () => {
    const { rerender } = show(<Box disabled offReason="This conversation is closed" />);
    expect(screen.getByRole("status").textContent).toBe("This conversation is closed");
    rerender(
      <MantineProvider>
        <Box offReason="This conversation is closed" />
      </MantineProvider>,
    );
    expect(screen.queryByText("This conversation is closed")).toBeNull();
  });
});
