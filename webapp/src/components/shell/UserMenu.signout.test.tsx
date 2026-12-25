import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLogoutConfirm } from "@/shell/menus";

const { logout } = vi.hoisted(() => ({ logout: vi.fn() }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u1", name: "Ana Putri", email: "ana@example.test" }, logout }),
}));
// The menu's links and the workspace switcher read the router, which this menu does not need to sign out.
vi.mock("./ShellMenuEntries", () => ({ ShellMenuEntries: () => null }));

import { UserMenu } from "./Rail";

afterEach(() => {
  cleanup();
  logout.mockReset();
  setLogoutConfirm(false);
});

async function chooseLogOut() {
  render(
    <MantineProvider env="test">
      <ModalsProvider>
        <UserMenu />
      </ModalsProvider>
    </MantineProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Ana Putri" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Log out" }));
}

const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("Log out in the rail's person menu", () => {
  it("signs out at once where no confirmation was asked for", async () => {
    await chooseLogOut();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks first where the product turned that on, and signs out only on the yes", async () => {
    setLogoutConfirm(true);
    await chooseLogOut();
    await screen.findByRole("dialog", { name: "Log out?" });
    expect(logout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("keeps the person signed in when they cancel", async () => {
    setLogoutConfirm(true);
    await chooseLogOut();
    await screen.findByRole("dialog", { name: "Log out?" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await gone();
    expect(logout).not.toHaveBeenCalled();
  });
});
