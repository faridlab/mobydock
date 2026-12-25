import { MantineProvider, Menu } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellMenuEntry } from "@/shell/menus";
import { ShellMenuEntries } from "./ShellMenuEntries";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (entries: ShellMenuEntry[]) =>
  render(
    <MantineProvider>
      <Menu opened withinPortal={false}>
        <Menu.Target>
          <button type="button">menu</button>
        </Menu.Target>
        <Menu.Dropdown>
          <ShellMenuEntries entries={entries} />
        </Menu.Dropdown>
      </Menu>
    </MantineProvider>,
  );

describe("an entry that opens an address", () => {
  it("opens it in a new tab, apart from the page, when the entry says so", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    show([{ key: "help", label: "Help", href: "https://help.example/", newTab: true }]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Help" }));
    expect(open).toHaveBeenCalledWith("https://help.example/", "_blank", "noopener");
  });
});
