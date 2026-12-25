import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RowActionsMenu } from "./RowActionsMenu";

/** The permissions the mocked caller lacks. */
const denied = vi.hoisted(() => new Set<string>(["thing:write"]));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ can: (p: string) => !denied.has(p) }),
}));

afterEach(() => {
  cleanup();
  denied.clear();
  denied.add("thing:write");
});

const open = (props: Partial<Parameters<typeof RowActionsMenu<{ id: string }>>[0]>) => {
  render(
    <MantineProvider>
      <RowActionsMenu row={{ id: "r-1" }} handlers={{}} {...props} />
    </MantineProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Row actions" }));
};

describe("the row menu's Add child", () => {
  it("is offered with the resource's own words when it has them, and hands over the row", async () => {
    const onAddChild = vi.fn();
    open({ handlers: { onAddChild, addChildLabel: "Add subcategory" } });
    fireEvent.click(await screen.findByText("Add subcategory"));
    expect(onAddChild).toHaveBeenCalledWith({ id: "r-1" });
  });

  it("reads 'Add child' without them", async () => {
    open({ handlers: { onAddChild: vi.fn() } });
    expect(await screen.findByText("Add child")).toBeTruthy();
  });

  it("is left out where no handler is given, and where the caller may not write", async () => {
    open({ handlers: { onView: vi.fn() } });
    await screen.findByText("View");
    expect(screen.queryByText("Add child")).toBeNull();
    cleanup();
    open({
      handlers: { onView: vi.fn(), onAddChild: vi.fn() },
      permissions: { write: "thing:write" as never },
    });
    await screen.findByText("View");
    expect(screen.queryByText("Add child")).toBeNull();
  });
});

describe("the row menu per action", () => {
  const all = {
    onView: vi.fn(),
    onEdit: vi.fn(),
    onDuplicate: vi.fn(),
    onAddChild: vi.fn(),
    onDelete: vi.fn(),
  };
  const permissions = {
    read: "thing:read",
    create: "thing:create",
    update: "thing:update",
    delete: "thing:delete",
    restore: "thing:restore",
    purge: "thing:purge",
  };

  it("offers every action to a caller who holds them all", async () => {
    denied.clear();
    open({ handlers: all, permissions });
    for (const name of ["View", "Edit", "Duplicate", "Add child", "Delete"]) {
      expect(await screen.findByText(name)).toBeTruthy();
    }
  });

  it("hides Edit without update, and Duplicate and Add child without create, and Delete without delete", async () => {
    denied.clear();
    denied.add("thing:update");
    open({ handlers: all, permissions });
    await screen.findByText("View");
    expect(screen.queryByText("Edit")).toBeNull();
    expect(screen.getByText("Duplicate")).toBeTruthy();
    cleanup();
    denied.clear();
    denied.add("thing:create");
    denied.add("thing:delete");
    open({ handlers: all, permissions });
    await screen.findByText("Edit");
    expect(screen.queryByText("Duplicate")).toBeNull();
    expect(screen.queryByText("Add child")).toBeNull();
    expect(screen.queryByText("Delete")).toBeNull();
  });

  it("asks purge, not delete, for deleting forever from the trash, and restore for restoring", async () => {
    denied.clear();
    denied.add("thing:purge");
    open({ handlers: { onRestore: vi.fn(), onPermanentDelete: vi.fn() }, permissions });
    await screen.findByText("Restore");
    expect(screen.queryByText("Delete permanently")).toBeNull();
    cleanup();
    denied.clear();
    denied.add("thing:restore");
    open({ handlers: { onRestore: vi.fn(), onPermanentDelete: vi.fn() }, permissions });
    await screen.findByText("Delete permanently");
    expect(screen.queryByText("Restore")).toBeNull();
  });
});

describe("the row's actions drawn as icons", () => {
  const draw = (props: Partial<Parameters<typeof RowActionsMenu<{ id: string }>>[0]>) =>
    render(
      <MantineProvider>
        <RowActionsMenu row={{ id: "r-1" }} handlers={{}} look="icons" {...props} />
      </MantineProvider>,
    );

  it("puts edit and delete on the row, each handing over the row, with no menu for them", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    draw({ handlers: { onView: vi.fn(), onEdit, onDelete, onDuplicate: vi.fn() } });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onEdit).toHaveBeenCalledWith({ id: "r-1" });
    expect(onDelete).toHaveBeenCalledWith({ id: "r-1" });
    expect(screen.queryByRole("button", { name: "Row actions" })).toBeNull();
  });

  it("offers restore as a button and delete-permanently as an icon in the trash", () => {
    const onRestore = vi.fn();
    draw({ handlers: { onRestore, onPermanentDelete: vi.fn() } });
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(onRestore).toHaveBeenCalledWith({ id: "r-1" });
    expect(screen.getByRole("button", { name: "Delete permanently" })).toBeTruthy();
  });

  it("keeps the row's own moves behind a menu after the icons", async () => {
    const start = vi.fn();
    draw({ handlers: { onEdit: vi.fn() }, extra: [{ id: "ship", label: "Ship", start }] });
    fireEvent.click(screen.getByRole("button", { name: "Row actions" }));
    fireEvent.click(await screen.findByText("Ship"));
    expect(start).toHaveBeenCalled();
  });
});
