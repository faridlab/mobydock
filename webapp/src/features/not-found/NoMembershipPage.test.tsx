import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLayout } from "@/components/AppLayout";
import { resetI18n, setLocale, translate } from "@/lib/i18n/core";
import { setSwitchWorkspaceTarget } from "@/shell/noMembership";

const auth = vi.hoisted(() => ({ logout: vi.fn(), user: {} as Record<string, unknown> | null }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ user: auth.user, logout: auth.logout }),
}));

const show = () =>
  render(
    <MantineProvider>
      <AppLayout />
    </MantineProvider>,
  );

beforeEach(() => {
  auth.logout.mockReset();
  auth.user = { id: "u-1", name: "Ann", email: "a@b.c", roles: [], member: false };
  setLocale("en");
});
afterEach(() => {
  cleanup();
  setSwitchWorkspaceTarget(null);
  resetI18n();
});

describe("a session whose account was removed from the workspace", () => {
  it("says so, instead of the generic 'nothing to see here', and offers to sign out", () => {
    show();
    expect(screen.getByRole("alert").textContent).toContain(
      "You are no longer a member of this workspace",
    );
    expect(screen.queryByText("Nothing to see here")).toBeNull();
    // No place to switch to was given, so signing out is the one way on.
    expect(screen.queryByRole("link", { name: "Switch workspace" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it("offers to switch workspace where the product names the page", () => {
    setSwitchWorkspaceTarget(() => "https://platform.example/stores");
    show();
    expect(screen.getByRole("link", { name: "Switch workspace" }).getAttribute("href")).toBe(
      "https://platform.example/stores",
    );
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("leaves out the switch while the product has no address for it yet", () => {
    setSwitchWorkspaceTarget(() => undefined);
    show();
    expect(screen.queryByRole("link", { name: "Switch workspace" })).toBeNull();
  });

  it("is worded in Indonesian too, in the words the product has set for it", () => {
    setLocale("id");
    show();
    const said = translate("id", "shell.noMember.title");
    expect(said).not.toBe(translate("en", "shell.noMember.title"));
    expect(screen.getByRole("alert").textContent).toContain(said);
  });
});
