import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { auth } = vi.hoisted(() => ({ auth: { twoFactorDueAt: null as string | null } }));

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api/adapters", () => ({ session: {}, wire: {} }));

const { tokenStore } = await import("@/auth/tokenStore");
const { TwoFactorGraceNotice } = await import("./TwoFactorGraceNotice");

const DAY = 86_400_000;
const inAMonth = () => new Date(Date.now() + 30 * DAY).toISOString();

function draw() {
  return render(
    <MantineProvider>
      <TwoFactorGraceNotice />
    </MantineProvider>,
  );
}

const card = () => document.querySelector("[data-two-factor-grace]") as HTMLElement | null;

beforeEach(() => {
  auth.twoFactorDueAt = inAMonth();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe("the two-factor grace notice", () => {
  it("keeps its bottom gap above the phone tab bar when the bar is visible", () => {
    draw();
    expect(card()?.parentElement?.style.getPropertyValue("--affix-bottom")).toBe(
      "calc(16px + var(--bb-tab-bar, 0px))",
    );
  });

  it("takes clicks only on its card: its fixed box is no wider than the card and passes clicks through", () => {
    draw();
    const el = card();
    expect(el).not.toBeNull();
    const box = el?.parentElement as HTMLElement;
    // The box Mantine's Affix draws is fixed to the window. Stretched from edge to edge (left and right both set)
    // it covered a full-width band of the page, and every row and menu item under that band stopped answering.
    expect(box.style.getPropertyValue("--affix-left")).toBe("");
    expect(box.style.getPropertyValue("--affix-right")).not.toBe("");
    expect(box.style.pointerEvents).toBe("none");
    expect(el?.style.pointerEvents).toBe("auto");
  });

  it("stays hidden once dismissed, through a new mount and a reload", async () => {
    const first = draw();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hide" })));
    expect(card()).toBeNull();
    first.unmount();
    // A route change or a frame swap mounts the notice again.
    draw();
    expect(card()).toBeNull();
    cleanup();
    // A reload keeps the tab's session storage; the grace date comes back from it.
    expect(tokenStore.getTwoFactorDueHidden()).toBe(auth.twoFactorDueAt);
    draw();
    expect(card()).toBeNull();
  });

  it("comes back for the next sign-in, and for a changed grace date", () => {
    const due = auth.twoFactorDueAt as string;
    tokenStore.setTwoFactorDueHidden(due);
    draw();
    expect(card()).toBeNull();
    cleanup();
    tokenStore.clear();
    draw();
    expect(card()).not.toBeNull();
    cleanup();
    tokenStore.setTwoFactorDueHidden(due);
    auth.twoFactorDueAt = new Date(Date.now() + 10 * DAY).toISOString();
    draw();
    expect(card()).not.toBeNull();
  });
});
