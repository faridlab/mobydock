/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { Anchor, MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTimezone, setTimezone } from "@/lib/format";
import { setLocale } from "@/lib/i18n";
import { stateWord } from "../desk/StateWord";
import {
  Callout,
  Card,
  COLUMNS_STACK_BELOW,
  Columns,
  CopyIconButton,
  canScanCodes,
  PhotoStrip,
  ScanCodeButton,
  type Slot,
  SlotPicker,
  StatusPill,
  StepBar,
  setStatusTones,
  TextLink,
  Timeline,
  toneOf,
} from "../shared";
import { theme } from "../theme/theme";
import { resetStatusTones, teachTone } from "../theme/tone";

afterEach(() => {
  cleanup();
  resetTimezone();
  resetStatusTones();
  setLocale("en");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (node: ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

/** jsdom lays nothing out: give every element this width, and fire the observers with it. */
function layOut(width: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    width,
    height: 40,
    top: 0,
    left: 0,
    right: width,
    bottom: 40,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

describe("Columns", () => {
  it("sets the side column beside the main one when it has the room", () => {
    layOut(COLUMNS_STACK_BELOW + 100);
    const { container } = show(<Columns main={<p>Lines</p>} aside={<p>Buyer</p>} />);
    expect(container.querySelector("[data-columns]")?.getAttribute("data-columns")).toBe("2");
  });

  it("stacks the side column under the main one in a narrow room", () => {
    layOut(COLUMNS_STACK_BELOW - 1);
    const { container } = show(<Columns main={<p>Lines</p>} aside={<p>Buyer</p>} />);
    const columns = container.querySelector("[data-columns]");
    expect(columns?.getAttribute("data-columns")).toBe("1");
    // Main first, then the side: the reading order of a phone.
    expect(columns?.textContent).toBe("LinesBuyer");
  });
});

describe("Callout", () => {
  it("shows its tone, title, words and its one action", () => {
    show(
      <Callout
        tone="bad"
        title="Paid but cannot be sent"
        action={<button type="button">Refund</button>}
      >
        The stock ran out after payment.
      </Callout>,
    );
    const well = screen.getByText("Paid but cannot be sent").closest("[data-tone]");
    expect(well?.getAttribute("data-tone")).toBe("bad");
    expect(screen.getByText("The stock ran out after payment.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refund" })).toBeTruthy();
  });

  it("is the small grey well for a note", () => {
    show(
      <Callout compact title="Note">
        Wrap it as a gift
      </Callout>,
    );
    const well = screen.getByText("Wrap it as a gift").closest("[data-tone]");
    expect(well?.getAttribute("data-tone")).toBe("neutral");
    expect(well?.hasAttribute("data-compact")).toBe(true);
  });
});

describe("StepBar", () => {
  const steps = [
    { key: "a", label: "Paid", at: "13 Nov" },
    { key: "b", label: "Packed" },
    { key: "c", label: "Sent" },
    { key: "d", label: "Done" },
  ];

  it("ticks the steps behind, rings the one it stands on and leaves the rest hollow", () => {
    show(<StepBar steps={steps} current={1} label="Progress" />);
    const items = within(screen.getByRole("list", { name: "Progress" })).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-state"))).toEqual([
      "done",
      "current",
      "todo",
      "todo",
    ]);
    expect(items[1]?.getAttribute("aria-current")).toBe("step");
    expect(items[0]?.textContent).toContain("13 Nov");
  });

  it("draws the last step reached as done, unless the road stopped there", () => {
    const { rerender } = show(<StepBar steps={steps} current={3} label="Progress" />);
    expect(screen.getAllByRole("listitem")[3]?.getAttribute("data-state")).toBe("done");
    rerender(
      <MantineProvider>
        <StepBar steps={steps} current={3} stopped label="Progress" />
      </MantineProvider>,
    );
    expect(screen.getAllByRole("listitem")[3]?.getAttribute("data-state")).toBe("current");
    expect(screen.getByRole("list").hasAttribute("data-stopped")).toBe(true);
  });
});

describe("Timeline", () => {
  it("lists what happened in the order given, with times, notes and tones", () => {
    show(
      <Timeline
        label="History"
        entries={[
          { key: "2", title: "Cancelled", at: "14 Nov", note: "Out of stock", tone: "bad" },
          { key: "1", title: "Placed", at: "13 Nov" },
        ]}
      />,
    );
    const items = within(screen.getByRole("list", { name: "History" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Cancelled14 NovOut of stock",
      "Placed13 Nov",
    ]);
    expect(items[0]?.getAttribute("data-tone")).toBe("bad");
    expect(items[1]?.hasAttribute("data-tone")).toBe(false);
  });
});

describe("PhotoStrip", () => {
  const photos = [
    { src: "https://files.example.test/a.jpg", alt: "Photo A" },
    { src: "https://files.example.test/b.jpg", alt: "Photo B" },
  ];

  it("draws nothing without photos", () => {
    show(<PhotoStrip photos={[]} label="Photos" />);
    expect(screen.queryByRole("list", { name: "Photos" })).toBeNull();
  });

  it("shows one tile per photo, named by its words", () => {
    show(<PhotoStrip photos={photos} label="Photos" />);
    const tiles = within(screen.getByRole("list", { name: "Photos" })).getAllByRole("button");
    expect(tiles.map((b) => b.getAttribute("aria-label"))).toEqual(["Photo A", "Photo B"]);
  });

  it("opens the pressed photo large, titled by its words", async () => {
    show(<PhotoStrip photos={photos} label="Photos" />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Photo B" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Photo B")).toBeTruthy();
    const large = within(dialog).getByRole("img", { name: "Photo B" });
    expect(large.getAttribute("src")).toBe("https://files.example.test/b.jpg");
  });

  it("swaps a photo that cannot be loaded for the no-photo tile", () => {
    show(<PhotoStrip photos={photos.slice(0, 1)} label="Photos" />);
    const tile = screen.getByRole("button", { name: "Photo A" });
    fireEvent.error(tile.querySelector("img") as HTMLImageElement);
    expect(within(tile).getByRole("img", { name: "The image could not be loaded" })).toBeTruthy();
  });

  it("tells the screen which photo failed, once per failure", () => {
    const onBroken = vi.fn();
    show(<PhotoStrip photos={photos} label="Photos" onBroken={onBroken} />);
    fireEvent.error(
      screen.getByRole("button", { name: "Photo B" }).querySelector("img") as HTMLImageElement,
    );
    expect(onBroken).toHaveBeenCalledTimes(1);
    expect(onBroken).toHaveBeenCalledWith(photos[1]);
  });

  it("loads a photo handed back with a new address, in its tile and in the open large view", async () => {
    const onBroken = vi.fn();
    const old = [{ src: "https://files.example.test/a.jpg?sig=old", alt: "Photo A" }];
    const { rerender } = show(<PhotoStrip photos={old} label="Photos" onBroken={onBroken} />);
    fireEvent.click(screen.getByRole("button", { name: "Photo A" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.error(within(dialog).getByRole("img", { name: "Photo A" }));
    expect(onBroken).toHaveBeenCalledWith(old[0]);
    expect(within(dialog).getByRole("img", { name: "The image could not be loaded" })).toBeTruthy();

    const fresh = [{ src: "https://files.example.test/a.jpg?sig=new", alt: "Photo A" }];
    rerender(
      <MantineProvider>
        <PhotoStrip photos={fresh} label="Photos" onBroken={onBroken} />
      </MantineProvider>,
    );
    const large = within(await screen.findByRole("dialog")).getByRole("img", { name: "Photo A" });
    expect(large.getAttribute("src")).toBe(fresh[0]?.src);
    expect(onBroken).toHaveBeenCalledTimes(1);
  });
});

describe("Card that folds", () => {
  it("opens folded with its summary, and the header opens it", () => {
    show(
      <Card title="Payment" collapsible summary="Total 7.267.000 · Paid">
        <p>Subtotal</p>
      </Card>,
    );
    const toggle = screen.getByRole("button", { name: /Payment/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Total 7.267.000 · Paid")).toBeTruthy();
    expect(screen.queryByText("Subtotal")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Subtotal")).toBeTruthy();
    expect(screen.queryByText("Total 7.267.000 · Paid")).toBeNull();
  });

  it("stays a plain card without collapsible", () => {
    show(
      <Card title="Payment" summary="ignored">
        <p>Subtotal</p>
      </Card>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("heading", { name: "Payment" })).toBeTruthy();
    expect(screen.getByText("Subtotal")).toBeTruthy();
  });
});

describe("SlotPicker", () => {
  beforeEach(() => setTimezone("Asia/Jakarta"));

  const slots: Slot[] = [
    { id: "a", label: "Today 14.00", value: "2026-11-19T07:00:00.000Z" },
    { id: "b", label: "Tomorrow 09.00", hint: "first round", value: "2026-11-20T02:00:00.000Z" },
  ];

  function Harness({ start = null }: { start?: string | null }) {
    const [at, setAt] = useState<string | null>(start);
    return (
      <>
        <SlotPicker label="Pickup" slots={slots} value={at} onChange={setAt} />
        <output data-testid="value">{at ?? "none"}</output>
      </>
    );
  }

  it("picks a slot's moment, and the arrow keys move the choice", () => {
    show(<Harness />);
    const group = screen.getByRole("radiogroup", { name: "Pickup" });
    const [today, tomorrow, other] = within(group).getAllByRole("radio");
    fireEvent.click(today as HTMLElement);
    expect(screen.getByTestId("value").textContent).toBe("2026-11-19T07:00:00.000Z");
    expect(today?.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(today as HTMLElement, { key: "ArrowRight" });
    expect(screen.getByTestId("value").textContent).toBe("2026-11-20T02:00:00.000Z");
    expect(tomorrow?.getAttribute("aria-checked")).toBe("true");
    expect(tomorrow?.textContent).toContain("first round");
    expect(other?.getAttribute("aria-checked")).toBe("false");
  });

  it("offers a time of one's own, and a moment no slot stands for opens on it", () => {
    show(<Harness />);
    fireEvent.click(screen.getByRole("radio", { name: "Other time" }));
    expect(screen.getByTestId("value").textContent).toBe("none");
    expect(screen.getByText("Pick a time")).toBeTruthy();
    cleanup();

    show(<Harness start="2026-11-21T05:00:00.000Z" />);
    expect(screen.getByRole("radio", { name: "Other time" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByText("Pick a time")).toBeTruthy();
  });
});

describe("CopyIconButton", () => {
  it("copies the value and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show(<CopyIconButton value="ORD-1042" label="order number" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy order number" }));
    });
    expect(writeText).toHaveBeenCalledWith("ORD-1042");
    expect(screen.getAllByRole("status").some((el) => el.textContent === "Copied")).toBe(true);
  });
});

describe("ScanCodeButton", () => {
  it("is not offered where the browser cannot read codes", () => {
    vi.stubGlobal("BarcodeDetector", undefined);
    expect(canScanCodes()).toBe(false);
    const { container } = show(<ScanCodeButton onScan={() => {}} label="Scan the code" />);
    expect(container.querySelector("button")).toBeNull();
  });

  it("reads a code from the camera, hands it over and lets the camera go", async () => {
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] };
    vi.stubGlobal(
      "BarcodeDetector",
      class {
        detect = vi.fn().mockResolvedValue([{ rawValue: " JP1234567 " }]);
      },
    );
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    expect(canScanCodes()).toBe(true);

    const onScan = vi.fn();
    show(<ScanCodeButton onScan={onScan} label="Scan the code" />);
    fireEvent.click(screen.getByRole("button", { name: "Scan the code" }));
    await waitFor(() => expect(onScan).toHaveBeenCalledWith("JP1234567"), { timeout: 2000 });
    await waitFor(() => expect(stop).toHaveBeenCalled());
  });

  it("says when the camera is refused", async () => {
    vi.stubGlobal(
      "BarcodeDetector",
      class {
        detect = vi.fn();
      },
    );
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    show(<ScanCodeButton onScan={() => {}} label="Scan the code" />);
    fireEvent.click(screen.getByRole("button", { name: "Scan the code" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

describe("setStatusTones", () => {
  it("gives a product's state its tone, and its translated word follows", () => {
    expect(toneOf("requested")).toBe("neutral");
    teachTone("Diajukan", "requested");
    setStatusTones({ requested: "warn" });
    expect(toneOf("requested")).toBe("warn");
    expect(toneOf("Requested")).toBe("warn");
    expect(toneOf("Diajukan")).toBe("warn");

    show(<StatusPill status="requested" label="Diajukan" />);
    expect(screen.getByText("Diajukan")).toBeTruthy();
  });

  it("overrides a tone the skeleton reads off the word", () => {
    expect(toneOf("processing")).toBe("info");
    setStatusTones({ processing: "warn" });
    expect(toneOf("processing")).toBe("warn");
    resetStatusTones();
    expect(toneOf("processing")).toBe("info");
  });

  it("scopes a tone to one resource, so a value can mean work waiting in one list and done in another", () => {
    teachTone("Perlu diproses", "paid");
    setStatusTones({ paid: "warn" }, "ticket");
    expect(toneOf("paid", "ticket")).toBe("warn");
    expect(toneOf("Perlu diproses", "ticket")).toBe("warn");
    // Elsewhere, and with no resource named, the value keeps the tone the skeleton reads off it.
    expect(toneOf("paid", "invoice")).toBe("good");
    expect(toneOf("paid")).toBe("good");
    // A resource's own tone wins over the product-wide one.
    setStatusTones({ paid: "bad" });
    expect(toneOf("paid", "ticket")).toBe("warn");
    expect(toneOf("paid")).toBe("bad");
  });

  it("colours a list's state word by its resource's tones", () => {
    setStatusTones({ paid: "warn" }, "ticket");
    show(
      <>
        {stateWord("paid", "To process", "ticket")}
        {stateWord("paid", "Paid out", "invoice")}
      </>,
    );
    const pill = (text: string) => screen.getByText(text).closest("span") as HTMLElement;
    expect(pill("To process").style.color).toBe("var(--bb-warn)");
    expect(pill("Paid out").style.color).toBe("var(--bb-good)");
  });
});

describe("TextLink", () => {
  it("is a link in the accent colour, with an arrow when it opens another record", async () => {
    const router = createRouter({
      routeTree: createRootRoute({
        component: () => (
          <TextLink to="/records/7" arrow>
            See the payment
          </TextLink>
        ),
      }),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();
    show(<RouterProvider router={router} />);
    const link = await screen.findByRole("link", { name: "See the payment" });
    expect(link.getAttribute("href")).toBe("/records/7");
    expect(link.className).toMatch(/textLink/);
    expect(link.getAttribute("data-arrow")).toBe("true");
    expect(link.querySelector("svg")).toBeTruthy();
  });

  it("is a plain link with an address, and a button with neither", () => {
    const onClick = vi.fn();
    show(
      <>
        <TextLink href="tel:+62812">0812</TextLink>
        <TextLink onClick={onClick}>Change</TextLink>
      </>,
    );
    const call = screen.getByRole("link", { name: "0812" });
    expect(call.getAttribute("href")).toBe("tel:+62812");
    expect(call.className).toMatch(/textLink/);
    expect(call.hasAttribute("data-arrow")).toBe(false);
    expect(call.querySelector("svg")).toBeNull();

    const change = screen.getByRole("button", { name: "Change" });
    expect(change.getAttribute("type")).toBe("button");
    expect(change.className).toMatch(/textLink/);
    fireEvent.click(change);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("gives a plain Anchor the same link face, and lets one link keep its own colour", () => {
    render(
      <MantineProvider theme={theme}>
        <Anchor href="/help">Help</Anchor>
        <Anchor href="/back" c="dimmed">
          Back
        </Anchor>
      </MantineProvider>,
    );
    const help = screen.getByRole("link", { name: "Help" });
    expect(help.className).toMatch(/anchor/);
    expect(help.getAttribute("data-underline")).toBe("hover");
    const back = screen.getByRole("link", { name: "Back" });
    expect(back.className).toMatch(/anchor/);
    expect(back.getAttribute("style") ?? "").toMatch(/dimmed/);
  });
});

describe("a note with an action on a phone", () => {
  // Style sheets are read from disk: under Vitest a `.css` import comes back empty.
  it("puts the action under the words, the small note too", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "parts.module.css"), "utf8");
    const phone = css.slice(css.indexOf("@media (max-width: 639px)"), css.indexOf("Step bar"));
    expect(phone).not.toContain(":not([data-compact])");
    expect(phone).toMatch(/\.calloutAction\s*\{[^}]*flex-basis:\s*100%/);
  });
});
