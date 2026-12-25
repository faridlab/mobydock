import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { usePanel } from "@/shell/panel";
import { wideWindow } from "@/test/fixtures";
import { ReadOnlyScope, type SectionCompleteness, useReadOnly, useSaveSection } from "../shared";
import { SectionIndex } from "./SectionIndex";
import { SettingsPage, SettingsSection } from "./SettingsPage";

/**
 * jsdom lays nothing out, so the tests say how wide things are and where they sit: `widths` by a data attribute
 * the element carries, `tops` by section id. ResizeObserver is a fake the test can fire.
 */
let pageWidth = 1000;
let tops: Record<string, number> = {};
const observers = new Set<{ cb: ResizeObserverCallback; el?: Element }>();
const originalRO = window.ResizeObserver;

beforeEach(() => {
  pageWidth = 1000;
  tops = {};
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const section = this.getAttribute("data-section-anchor");
    const top = section ? (tops[section] ?? 0) : 0;
    return {
      width: pageWidth,
      height: 100,
      top,
      left: 0,
      right: pageWidth,
      bottom: top + 100,
      x: 0,
      y: top,
      toJSON() {},
    };
  });
  window.ResizeObserver = class {
    entry: { cb: ResizeObserverCallback; el?: Element };
    constructor(cb: ResizeObserverCallback) {
      this.entry = { cb };
      observers.add(this.entry);
    }
    observe(el: Element) {
      this.entry.el = el;
    }
    unobserve() {}
    disconnect() {
      observers.delete(this.entry);
    }
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  observers.clear();
  window.ResizeObserver = originalRO;
});

/** Every observed element now has `width` of room. */
function resize(width: number) {
  pageWidth = width;
  act(() => {
    for (const o of [...observers]) {
      if (!o.el) continue;
      o.cb(
        [{ target: o.el, contentRect: { width } } as unknown as ResizeObserverEntry],
        {} as ResizeObserver,
      );
    }
  });
}

const show = (node: ReactNode) =>
  render(
    <MantineProvider env="test">
      <ModalsProvider>{node}</ModalsProvider>
    </MantineProvider>,
  );

/** A section's content: a field that reports how complete it is and saves through `save`. */
function Field({
  name,
  completeness,
  save = () => {},
}: {
  name: string;
  completeness?: SectionCompleteness;
  save?: () => Promise<void> | void;
}) {
  const [saved, setSaved] = useState("");
  const [value, setValue] = useState("");
  useSaveSection({
    isDirty: value !== saved,
    completeness,
    save: async () => {
      await save();
      setSaved(value);
    },
    reset: () => setValue(saved),
  });
  return (
    <input aria-label={name} value={value} onChange={(e) => setValue(e.currentTarget.value)} />
  );
}

const sectionOf = (title: string) =>
  screen.getByRole("heading", { name: title }).closest("[data-settings-section]") as HTMLElement;

describe("SettingsSection", () => {
  it("puts the title beside the card from 840px of room, above it below that", () => {
    pageWidth = 1000;
    show(
      <SettingsPage title="Store profile">
        <SettingsSection title="Identity" description="Name, tagline and logo.">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    const section = sectionOf("Identity");
    expect(section.getAttribute("data-columns")).toBe("2");
    expect(within(section).getByText("Name, tagline and logo.")).toBeTruthy();
    // The card holds the content; the words sit outside it.
    const card = within(section).getByLabelText("Store name").closest("section");
    expect(card).not.toBe(section);
    expect(card?.textContent).not.toContain("Name, tagline and logo.");

    resize(839);
    expect(section.getAttribute("data-columns")).toBe("1");
    resize(840);
    expect(section.getAttribute("data-columns")).toBe("2");
  });

  it("starts in one column when it is narrow from the first paint", () => {
    pageWidth = 343;
    show(
      <SettingsPage title="Store profile">
        <SettingsSection title="Identity">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(sectionOf("Identity").getAttribute("data-columns")).toBe("1");
  });

  it("stacked, puts the title in the card's own header", () => {
    show(
      <SettingsPage title="Product">
        <SettingsSection layout="stacked" title="Photos" description="The first is the cover.">
          <Field name="Photo" />
        </SettingsSection>
      </SettingsPage>,
    );
    const section = sectionOf("Photos");
    expect(section.getAttribute("data-layout")).toBe("stacked");
    expect(section.hasAttribute("data-columns")).toBe(false);
    const card = screen.getByRole("heading", { name: "Photos" }).closest("section");
    expect(within(card as HTMLElement).getByLabelText("Photo")).toBeTruthy();
  });

  it("shows why its save failed at the top of its card", async () => {
    show(
      <SettingsPage title="Settings">
        <SettingsSection title="Shipping">
          <Field
            name="Courier"
            save={() => {
              throw new Error("Courier is not reachable");
            }}
          />
        </SettingsSection>
        <SettingsSection title="Payment">
          <Field name="Bank" />
        </SettingsSection>
      </SettingsPage>,
    );
    fireEvent.change(screen.getByLabelText("Courier"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Bank"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await within(sectionOf("Shipping")).findByRole("alert");
    expect(alert.textContent).toBe("Not saved: Courier is not reachable");
    expect(sectionOf("Shipping").hasAttribute("data-failed")).toBe(true);
    expect(within(sectionOf("Payment")).queryByRole("alert")).toBeNull();
  });
});

describe("SettingsPage", () => {
  const page = () => (
    <SettingsPage title="Store profile">
      <SettingsSection title="Identity">
        <Field name="Store name" />
      </SettingsSection>
    </SettingsPage>
  );

  it("folds the record panel while it is on the page, and brings it back when it goes", () => {
    // Beside the screen, on a wide window; a phone's panel never comes back by itself.
    onTestFinished(wideWindow());
    usePanel.getState().reset();
    usePanel.getState().open("gadget", "g-1");
    expect(usePanel.getState().collapsed).toBe(false);

    const view = show(page());
    expect(usePanel.getState().collapsed).toBe(true);
    // Folded, not closed: the record stays among the tabs.
    expect(usePanel.getState().tabs).toHaveLength(1);

    view.unmount();
    expect(usePanel.getState().collapsed).toBe(false);
    usePanel.getState().reset();
  });

  it("leaves a panel the person had already folded, or one holding nothing, as it was", () => {
    usePanel.getState().reset();
    usePanel.getState().open("gadget", "g-1");
    usePanel.getState().setCollapsed(true);
    show(page()).unmount();
    expect(usePanel.getState().collapsed).toBe(true);

    usePanel.getState().reset();
    show(page()).unmount();
    expect(usePanel.getState().collapsed).toBe(false);
    usePanel.getState().reset();
  });

  it("stacks the save bar's summary over its buttons when the bar has little room", () => {
    // A page beside a record panel: the bar is about 420px wide, far under the window's.
    pageWidth = 420;
    show(
      <SettingsPage
        title="Product"
        secondarySave={{ label: "Save and show", onSave: () => {}, emphasis: "primary" }}
      >
        <SettingsSection title="Identity">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    fireEvent.change(screen.getByLabelText("Store name"), { target: { value: "x" } });
    const bar = screen.getByRole("region", { name: "Unsaved changes" });
    expect(bar.getAttribute("data-narrow")).toBe("true");

    resize(700);
    expect(bar.hasAttribute("data-narrow")).toBe(false);
    resize(559);
    expect(bar.getAttribute("data-narrow")).toBe("true");
    resize(560);
    expect(bar.hasAttribute("data-narrow")).toBe(false);
  });

  it("shows the sections' shape while loading, then the sections", () => {
    const { rerender } = show(
      <SettingsPage title="Store profile" loading>
        <SettingsSection title="Identity">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(screen.getAllByRole("status", { name: "Loading" })[0].getAttribute("aria-busy")).toBe(
      "true",
    );
    expect(screen.queryByLabelText("Store name")).toBeNull();
    rerender(
      <MantineProvider env="test">
        <ModalsProvider>
          <SettingsPage title="Store profile">
            <SettingsSection title="Identity">
              <Field name="Store name" />
            </SettingsSection>
          </SettingsPage>
        </ModalsProvider>
      </MantineProvider>,
    );
    expect(screen.getByLabelText("Store name")).toBeTruthy();
  });

  it("shows LoadError with a retry when the page did not load", () => {
    const retry = vi.fn();
    show(
      <SettingsPage
        title="Store profile"
        error={new Error("boom")}
        what="the store profile"
        onRetry={retry}
      >
        <SettingsSection title="Identity">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(screen.getByText("We couldn't load the store profile")).toBeTruthy();
    expect(screen.queryByLabelText("Store name")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("gives a section its own loading and failed states", () => {
    show(
      <SettingsPage title="Settings">
        <SettingsSection title="Identity" loading>
          <Field name="Store name" />
        </SettingsSection>
        <SettingsSection title="Shipping" error={new Error("boom")} what="the shipping rates">
          <Field name="Courier" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(within(sectionOf("Identity")).getByRole("status").getAttribute("aria-busy")).toBe(
      "true",
    );
    expect(
      within(sectionOf("Shipping")).getByText("We couldn't load the shipping rates"),
    ).toBeTruthy();
  });
});

/** A long editor: four sections, one in each state the index shows. */
function Editor({ failPhotos = true }: { failPhotos?: boolean }) {
  return (
    <SettingsPage title="Product" index>
      <SettingsSection id="info" layout="stacked" title="Information">
        <Field name="Name" completeness={{ missing: 0 }} />
      </SettingsSection>
      <SettingsSection id="price" layout="stacked" title="Price and stock">
        <Field name="Price" completeness={{ missing: 2 }} />
      </SettingsSection>
      <SettingsSection id="other" layout="stacked" title="Other">
        <Field name="Slug" completeness={{ empty: true }} />
      </SettingsSection>
      <SettingsSection id="photos" layout="stacked" title="Photos">
        <Field
          name="Photo"
          completeness={{ missing: 0 }}
          save={() => {
            if (failPhotos) throw new Error("Upload failed");
          }}
        />
      </SettingsSection>
    </SettingsPage>
  );
}

const index = () => screen.getByRole("navigation", { name: "Sections" });
const item = (label: string) => within(index()).getByRole("button", { name: new RegExp(label) });

describe("SectionIndex", () => {
  it("marks each section done, missing with a count, optional and empty, or failed", async () => {
    show(<Editor />);
    expect(item("Information").getAttribute("data-state")).toBe("done");
    expect(item("Price and stock").getAttribute("data-state")).toBe("missing");
    expect(item("Price and stock").textContent).toContain("2 required");
    expect(item("Other").getAttribute("data-state")).toBe("empty");
    expect(item("Photos").getAttribute("data-state")).toBe("done");
    expect(within(index()).getByText("2 of 4 complete")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Photo"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(item("Photos").getAttribute("data-state")).toBe("error"));
    expect(within(index()).getByText("1 of 4 complete")).toBeTruthy();
    // Each mark is said, not only shown.
    expect(item("Information").textContent).toContain("Complete");
    expect(item("Other").textContent).toContain("Optional, empty");
    expect(item("Photos").textContent).toContain("Not saved");
  });

  it("gives a section that reports no completeness a neutral mark, left out of the progress", () => {
    show(
      <SettingsPage title="Product" index>
        <SettingsSection id="info" layout="stacked" title="Information">
          <Field name="Name" completeness={{ missing: 0 }} />
        </SettingsSection>
        <SettingsSection id="notes" layout="stacked" title="Notes">
          <Field name="Note" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(item("Information").getAttribute("data-state")).toBe("done");
    expect(item("Notes").getAttribute("data-state")).toBe("neutral");
    expect(item("Notes").textContent).toContain("No status");
    expect(item("Notes").textContent).not.toContain("Complete");
    expect(within(index()).getByText("1 of 1 complete")).toBeTruthy();
  });

  it("shows no progress line when no section reports completeness", () => {
    show(
      <SettingsPage title="Profile" index>
        <SettingsSection id="a" layout="stacked" title="Identity">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(item("Identity").getAttribute("data-state")).toBe("neutral");
    expect(within(index()).queryByText(/complete/)).toBeNull();
  });

  it("lists the sections in page order", () => {
    show(<Editor />);
    const ids = within(index())
      .getAllByRole("button")
      .map((b) => b.getAttribute("data-index-item"));
    expect(ids).toEqual(["info", "price", "other", "photos"]);
  });

  it("names a section by its short index label in the index, and by its full title on the card", () => {
    show(
      <SettingsPage title="Product" index>
        <SettingsSection id="info" layout="stacked" title="Product information" indexLabel="Info">
          <Field name="Name" completeness={{ missing: 0 }} />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(item("Info").getAttribute("data-index-item")).toBe("info");
    expect(within(index()).queryByText("Product information")).toBeNull();
    expect(screen.getByText("Product information")).toBeTruthy();
  });

  it("draws no mark, and lets its chips wrap, where no section has a state", () => {
    render(
      <MantineProvider env="test">
        <SettingsPage title="Profile" index>
          <SettingsSection id="identity" title="Identity">
            <p>Name</p>
          </SettingsSection>
        </SettingsPage>
      </MantineProvider>,
    );
    expect(index().querySelector("[data-mark]")).toBeNull();
    expect(item("Identity").textContent).toBe("Identity");
    expect(index().hasAttribute("data-wrap")).toBe(true);
  });

  it("is a side list on a wide page and a chip row on a narrow one", () => {
    pageWidth = 1000;
    show(<Editor />);
    expect(index().getAttribute("data-mode")).toBe("list");
    resize(343);
    expect(index().getAttribute("data-mode")).toBe("chips");
    // A chip row has no room for the progress line; the marks stay.
    expect(within(index()).queryByText(/of 4 complete/)).toBeNull();
    expect(item("Price and stock").getAttribute("data-state")).toBe("missing");
  });

  it("scrolls to a section on click and marks it as the current one", () => {
    const scrolled: string[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this.getAttribute("data-section-anchor") ?? "");
    });
    show(<Editor />);
    fireEvent.click(item("Other"));
    expect(scrolled).toEqual(["other"]);
    expect(item("Other").getAttribute("aria-current")).toBe("location");
    expect(item("Information").hasAttribute("aria-current")).toBe(false);
    expect(document.activeElement?.getAttribute("data-section-anchor")).toBe("other");
  });

  it("follows the scroll position", () => {
    show(
      <div data-testid="scroller" style={{ overflowY: "auto" }}>
        <Editor />
      </div>,
    );
    const scroller = screen.getByTestId("scroller");
    tops = { info: 0, price: 400, other: 800, photos: 1200 };
    fireEvent.scroll(scroller);
    expect(item("Information").getAttribute("aria-current")).toBe("location");

    tops = { info: -500, price: -100, other: 300, photos: 700 };
    fireEvent.scroll(scroller);
    expect(item("Price and stock").getAttribute("aria-current")).toBe("location");

    tops = { info: -900, price: -500, other: 100, photos: 500 };
    fireEvent.scroll(scroller);
    expect(item("Other").getAttribute("aria-current")).toBe("location");
  });

  it("reads in Indonesian", () => {
    setLocale("id");
    show(<Editor />);
    const nav = screen.getByRole("navigation", { name: "Bagian" });
    expect(within(nav).getByText("2 dari 4 lengkap")).toBeTruthy();
    expect(within(nav).getByText("2 wajib")).toBeTruthy();
  });

  it("renders nothing outside a page with sections", () => {
    show(
      <SettingsPage title="Empty">
        <SectionIndex />
      </SettingsPage>,
    );
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

describe("A paged section index", () => {
  const Paged = () => (
    <SettingsPage title="Product" index="paged">
      <SettingsSection id="info" layout="stacked" title="Information">
        <Field name="Name" completeness={{ missing: 0 }} />
      </SettingsSection>
      <SettingsSection id="price" layout="stacked" title="Price and stock">
        <Field name="Price" completeness={{ missing: 2 }} />
      </SettingsSection>
      <SettingsSection id="photos" layout="split" title="Photos">
        <Field name="Photo" />
      </SettingsSection>
    </SettingsPage>
  );
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("[data-settings-section]")]
      .filter((el) => !el.hidden)
      .map((el) => el.getAttribute("data-settings-section"));

  beforeEach(() => window.history.replaceState(null, "", "/"));
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("shows the first section only, and every section stays in the index", () => {
    show(<Paged />);
    expect(shown()).toEqual(["info"]);
    expect(item("Information").getAttribute("aria-current")).toBe("location");
    expect(within(index()).getAllByRole("button")).toHaveLength(3);
  });

  it("shows the section picked in the index and hides the one before, keeping what was typed", () => {
    show(<Paged />);
    fireEvent.change(screen.getByLabelText("Name", { selector: "input" }), {
      target: { value: "Kept" },
    });
    fireEvent.click(item("Price and stock"));
    expect(shown()).toEqual(["price"]);
    expect(item("Price and stock").getAttribute("aria-current")).toBe("location");
    // A split section, whose own display would override `hidden`, is hidden too.
    expect(document.querySelector<HTMLElement>('[data-settings-section="photos"]')?.hidden).toBe(
      true,
    );

    fireEvent.click(item("Information"));
    expect(shown()).toEqual(["info"]);
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Kept");
    // The hidden section's change still counts towards the save.
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("opens the section the address names, and writes the pick into the address", () => {
    window.history.replaceState(null, "", "/?tab=x&section=photos");
    show(<Paged />);
    expect(shown()).toEqual(["photos"]);
    fireEvent.click(item("Price and stock"));
    expect(window.location.search).toBe("?tab=x&section=price");
  });

  it("falls back to the first section when the address names none that exists", () => {
    window.history.replaceState(null, "", "/?section=nowhere");
    show(<Paged />);
    expect(shown()).toEqual(["info"]);
  });

  it("shows every section when the index is not paged", () => {
    show(<Editor />);
    expect(shown()).toHaveLength(4);
  });
});

describe("read-only pages and sections", () => {
  /** A field that is dirty from the start, so the save bar would show if the section counted. */
  function Dirty({ name }: { name: string }) {
    useSaveSection({ isDirty: true, save: () => {}, reset: () => {} });
    return <input aria-label={name} defaultValue="changed" />;
  }

  it("says once that the page cannot be changed, switches the controls off and draws no save bar", () => {
    show(
      <SettingsPage title="Store profile" readOnly>
        <SettingsSection title="Identity">
          <Dirty name="Store name" />
        </SettingsSection>
        <SettingsSection title="Contact" readOnly>
          <Dirty name="Phone" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(screen.getAllByText("You can read this page but not change it.")).toHaveLength(1);
    // A section inside a read-only page adds no line of its own.
    expect(screen.queryByText("You can read this part but not change it.")).toBeNull();
    expect(screen.getByLabelText("Store name").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("Phone").matches(":disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("takes a custom line, or none", () => {
    show(
      <SettingsPage title="Store profile" readOnly readOnlyMessage="Ask the owner to change this.">
        <SettingsSection title="Identity">
          <input aria-label="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(screen.getByText("Ask the owner to change this.")).toBeTruthy();
    cleanup();
    show(
      <SettingsPage title="Store profile" readOnly readOnlyMessage={null}>
        <SettingsSection title="Identity">
          <input aria-label="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(document.querySelector("[data-readonly]")).toBeNull();
  });

  it("makes one section read-only: its line, its controls off, nothing of it for the save bar", () => {
    show(
      <SettingsPage title="Payment">
        <SettingsSection title="Gateway" readOnly>
          <Dirty name="Merchant" />
        </SettingsSection>
        <SettingsSection title="Bank">
          <Field name="Account" />
        </SettingsSection>
      </SettingsPage>,
    );
    const gateway = sectionOf("Gateway");
    expect(within(gateway).getByText("You can read this part but not change it.")).toBeTruthy();
    expect(within(gateway).getByLabelText("Merchant").matches(":disabled")).toBe(true);
    // The read-only section is dirty by itself, yet holds no change: no bar, and the editable one still works.
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    const bank = sectionOf("Bank");
    expect(within(bank).getByLabelText("Account").matches(":disabled")).toBe(false);
    fireEvent.change(within(bank).getByLabelText("Account"), { target: { value: "x" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByText("1 unsaved change")).toBeTruthy();
  });

  it("leaves the page as it was when readOnly is not given", () => {
    show(
      <SettingsPage title="Store profile">
        <SettingsSection title="Identity">
          <Field name="Store name" />
        </SettingsSection>
      </SettingsPage>,
    );
    expect(document.querySelector("[data-readonly], [data-readonly-scope]")).toBeNull();
    expect(screen.getByLabelText("Store name").matches(":disabled")).toBe(false);
  });
});

describe("ReadOnlyScope", () => {
  function Probe() {
    return <output data-testid="probe">{String(useReadOnly())}</output>;
  }

  it("tells a part of its own whether it is read-only, and nests: inside a read-only scope it stays so", () => {
    show(
      <ReadOnlyScope readOnly={false}>
        <Probe />
      </ReadOnlyScope>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("false");
    cleanup();
    show(
      <ReadOnlyScope readOnly>
        <ReadOnlyScope readOnly={false} message={null}>
          <Probe />
        </ReadOnlyScope>
      </ReadOnlyScope>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("true");
    // One line for the screen, none from the inner scope.
    expect(document.querySelectorAll("[data-readonly]")).toHaveLength(1);
  });

  it("speaks the account's language", () => {
    setLocale("id");
    show(
      <ReadOnlyScope readOnly>
        <Probe />
      </ReadOnlyScope>,
    );
    expect(
      screen.getByText("Kamu bisa melihat halaman ini, tetapi tidak bisa mengubahnya."),
    ).toBeTruthy();
    setLocale("en");
  });
});
