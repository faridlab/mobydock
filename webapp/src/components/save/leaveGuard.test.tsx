import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { SaveBar } from "./SaveBar";
import { SaveScope, useSaveSection } from "./SaveScope";

afterEach(cleanup);

/** A route of this test's own router, which the app's registered route types do not know. */
const OTHER = "/other" as "/";

/** A page with one plain-state section and a link away; `save` decides whether saving works. */
function makeApp(save: (value: string) => Promise<void> | void) {
  function Field() {
    const [saved, setSaved] = useState("");
    const [value, setValue] = useState("");
    useSaveSection({
      id: "name",
      isDirty: value !== saved,
      save: async () => {
        await save(value);
        setSaved(value);
      },
      reset: () => setValue(saved),
    });
    return (
      <input aria-label="name" value={value} onChange={(e) => setValue(e.currentTarget.value)} />
    );
  }
  const root = createRootRoute({ component: () => <Outlet /> });
  const edit = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => (
      <SaveScope>
        <Field />
        <Link to={OTHER}>Elsewhere</Link>
        <SaveBar />
      </SaveScope>
    ),
  });
  const other = createRoute({
    getParentRoute: () => root,
    path: "/other",
    component: () => <p>Other page</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([edit, other]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <MantineProvider env="test">
      <ModalsProvider>
        <RouterProvider router={router} />
      </ModalsProvider>
    </MantineProvider>,
  );
  return router;
}

const leave = async () => fireEvent.click(await screen.findByRole("link", { name: "Elsewhere" }));
const dialog = () => screen.findByRole("dialog");
/** A button of the leave dialog (the page's own bar has a Save too). */
const answer = async (name: string | RegExp) =>
  fireEvent.click(within(await dialog()).getByRole("button", { name }));

describe("the router blocker", () => {
  it("lets a clean page go without asking", async () => {
    const router = makeApp(() => {});
    await leave();
    expect(await screen.findByText("Other page")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.state.location.pathname).toBe("/other");
  });

  it("asks on a dirty page, and Cancel stays with the changes", async () => {
    const router = makeApp(() => {});
    fireEvent.change(await screen.findByLabelText("name"), { target: { value: "x" } });
    await leave();
    const d = await dialog();
    expect(d.textContent).toContain("Leave with unsaved changes?");
    expect(d.textContent).toContain("1 change on this page is not saved yet.");
    await answer(/^Cancel/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/");
    expect((screen.getByLabelText("name") as HTMLInputElement).value).toBe("x");
  });

  it("discards and goes", async () => {
    const save = vi.fn();
    const router = makeApp(save);
    fireEvent.change(await screen.findByLabelText("name"), { target: { value: "x" } });
    await leave();
    await answer("Discard changes");
    expect(await screen.findByText("Other page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/other");
    expect(save).not.toHaveBeenCalled();
  });

  it("saves and goes, and stays when the save fails", async () => {
    let fail = true;
    const save = vi.fn(async () => {
      if (fail) throw new Error("Refused");
    });
    const router = makeApp(save);
    fireEvent.change(await screen.findByLabelText("name"), { target: { value: "x" } });

    await leave();
    await answer("Save");
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("1 section failed to save"),
    );
    expect(router.state.location.pathname).toBe("/");

    fail = false;
    await leave();
    await answer("Save");
    expect(await screen.findByText("Other page")).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("offers Simpan, Buang perubahan and Batal in Indonesian", async () => {
    setLocale("id");
    makeApp(() => {});
    fireEvent.change(await screen.findByLabelText("name"), { target: { value: "x" } });
    await leave();
    const d = within(await dialog());
    expect(d.getByRole("button", { name: "Simpan" })).toBeTruthy();
    expect(d.getByRole("button", { name: "Buang perubahan" })).toBeTruthy();
    expect(d.getByRole("button", { name: /^Batal/ })).toBeTruthy();
  });
});

describe("the unload prompt", () => {
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };

  it("is on only while the page holds unsaved changes", async () => {
    makeApp(() => {});
    const input = await screen.findByLabelText("name");
    expect(unload()).toBe(false);
    fireEvent.change(input, { target: { value: "x" } });
    expect(unload()).toBe(true);
    fireEvent.change(input, { target: { value: "" } });
    expect(unload()).toBe(false);
  });

  it("is off again once the changes are saved", async () => {
    makeApp(() => {});
    fireEvent.change(await screen.findByLabelText("name"), { target: { value: "x" } });
    expect(unload()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
    expect(unload()).toBe(false);
  });
});
