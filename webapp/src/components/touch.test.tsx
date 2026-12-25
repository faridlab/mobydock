/// <reference types="node" />

import { readFileSync } from "node:fs";
import path from "node:path";
import { Button, MantineProvider, NumberInput } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { formatDateTime, formatRelative } from "@/lib/format";
import { isTouch, TOUCH_QUERY } from "@/lib/touch";
import { openConfirm, openNotice } from "./confirm";
import { keycap } from "./keycap";
import { RelativeTime } from "./RelativeTime";
import c from "./theme/controls.module.css";
import { theme } from "./theme/theme";

/**
 * What a touch screen leaves out or does differently: keyboard chips, a hover-only date, a number field's
 * stepper arrows. The device is told to the components by the media query a phone answers to.
 */

function device(touch: boolean) {
  const before = window.matchMedia;
  window.matchMedia = (q: string) =>
    ({
      matches: touch && q === TOUCH_QUERY,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
  onTestFinished(() => {
    window.matchMedia = before;
  });
}

afterEach(cleanup);

describe("a keyboard chip", () => {
  it("is drawn for a pointer device and is nothing on a touch screen", () => {
    device(false);
    expect(isTouch()).toBe(false);
    expect(keycap("esc")).toBeTruthy();
    device(true);
    expect(isTouch()).toBe(true);
    expect(keycap("esc")).toBeUndefined();
  });

  it("leaves the confirm and notice dialogs' way out without one on a touch screen", async () => {
    device(true);
    render(
      <MantineProvider>
        <ModalsProvider>
          <Button
            onClick={() =>
              openConfirm({
                title: "Sure?",
                children: "Really",
                labels: { confirm: "Yes", cancel: "No" },
              })
            }
          >
            ask
          </Button>
          <Button onClick={() => openNotice({ title: "FYI", children: "Heads up" })}>tell</Button>
        </ModalsProvider>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByText("ask"));
    await screen.findByText("Really");
    expect(document.querySelector("kbd")).toBeNull();
    fireEvent.click(screen.getByText("No"));
    fireEvent.click(screen.getByText("tell"));
    await screen.findByText("Heads up");
    expect(document.querySelector("kbd")).toBeNull();
  });

  it("is drawn in them for a pointer device", async () => {
    device(false);
    render(
      <MantineProvider>
        <ModalsProvider>
          <Button
            onClick={() =>
              openConfirm({
                title: "Sure?",
                children: "Really",
                labels: { confirm: "Yes", cancel: "No" },
              })
            }
          >
            ask
          </Button>
        </ModalsProvider>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByText("ask"));
    await screen.findByText("Really");
    await waitFor(() => expect(document.querySelector("kbd")?.textContent).toBe("esc"));
  });
});

describe("an exact date beside its relative words", () => {
  const at = new Date(Date.now() - 9 * 24 * 3600 * 1000).toISOString();
  const wrap = (node: React.ReactNode) => <MantineProvider>{node}</MantineProvider>;

  it("is the tooltip for a pointer device, with no button to press", () => {
    device(false);
    render(wrap(<RelativeTime at={at} />));
    const el = screen.getByText(formatRelative(at));
    expect(el.getAttribute("title")).toBe(formatDateTime(at));
    expect(el.closest("button")).toBeNull();
  });

  it("is one tap away on a touch screen: the tap shows the date, the next the words again", () => {
    device(true);
    render(wrap(<RelativeTime at={at} />));
    const button = screen.getByRole("button", {
      name: `${formatRelative(at)}, ${formatDateTime(at)}`,
    });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.textContent).toBe(formatRelative(at));
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toBe(formatDateTime(at));
    fireEvent.click(button);
    expect(button.textContent).toBe(formatRelative(at));
  });

  it("draws a dash, not a button, for a moment that is missing", () => {
    device(true);
    render(wrap(<RelativeTime at={undefined} />));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("-")).toBeTruthy();
  });
});

describe("a number field's stepper arrows", () => {
  const css = readFileSync(path.join(import.meta.dirname, "theme", "controls.module.css"), "utf8");

  it("are the theme's to take away: every number field wears the two classes", () => {
    render(
      <MantineProvider theme={theme}>
        <NumberInput label="Count" defaultValue={3} />
      </MantineProvider>,
    );
    const input = screen.getByLabelText("Count");
    const root = input.closest(".mantine-NumberInput-root") as HTMLElement;
    expect(root.className).toContain(c.numberRoot);
    expect(root.querySelector(".mantine-NumberInput-controls")?.className).toContain(
      c.numberControls,
    );
  });

  it("go on a touch screen, and the room they held goes with them", () => {
    const touch = css.slice(css.indexOf("@media (hover: none) and (pointer: coarse)"));
    expect(touch).toMatch(/\.numberControls\s*{\s*display:\s*none/);
    expect(touch).toContain("--ni-right-section-width-sm: 0px");
    // And only there: a pointer device keeps its arrows.
    expect(css.slice(0, css.indexOf("@media (hover: none) and (pointer: coarse)"))).not.toMatch(
      /\.numberControls\s*{\s*display:\s*none/,
    );
  });
});
