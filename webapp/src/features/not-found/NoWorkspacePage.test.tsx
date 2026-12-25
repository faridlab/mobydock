import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/** What stands in for the frame while no workspace is open: a loader, "you belong to none", or the failure. */
const auth = vi.hoisted(() => ({ logout: vi.fn(async () => {}) }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));

const { useWorkspaceStore } = await import("@/auth/workspace");
const { NoWorkspacePage } = await import("./NoWorkspacePage");

const show = () =>
  render(
    <MantineProvider>
      <NoWorkspacePage />
    </MantineProvider>,
  );

afterEach(() => {
  cleanup();
  useWorkspaceStore.setState({ status: "idle", error: null });
});

describe("the shell before a workspace is open", () => {
  it("says the person belongs to none, and offers to sign out", () => {
    useWorkspaceStore.setState({ status: "empty" });
    show();
    expect(screen.getByText("You do not belong to a workspace yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.logout).toHaveBeenCalled();
  });

  it("says the list could not be read, with a way to try again", () => {
    useWorkspaceStore.setState({ status: "failed", error: new Error("down") });
    show();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("waits while it is read", () => {
    useWorkspaceStore.setState({ status: "loading" });
    show();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
