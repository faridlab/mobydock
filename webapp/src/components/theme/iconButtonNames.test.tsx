import { Drawer, MantineProvider, Pagination } from "@mantine/core";
import { DatePicker } from "@mantine/dates";
import { ModalsProvider, modals } from "@mantine/modals";
import { Notifications, notifications } from "@mantine/notifications";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { openConfirm, openNotice } from "@/components/confirm";
import { resetI18n, switchLocale } from "@/lib/i18n/core";
import { theme } from "./theme";

/**
 * The buttons Mantine draws as a bare icon (a dialog's cross, a toast's, a pager's arrows) say what they do, in the
 * language in use: the theme names them once, for every caller.
 */

afterEach(() => {
  act(() => {
    modals.closeAll();
    notifications.clean();
  });
  cleanup();
  resetI18n();
});

const app = (node?: React.ReactNode) => (
  <MantineProvider theme={theme} env="test">
    <Notifications />
    <ModalsProvider>{node}</ModalsProvider>
  </MantineProvider>
);

describe.each([
  ["en", "Close", "Previous", "Next"],
  ["id", "Tutup", "Sebelumnya", "Berikutnya"],
] as const)("an icon-only button, in %s", (locale, close, previous, next) => {
  it("is named on a confirm dialog and a notice", async () => {
    await switchLocale(locale);
    render(app());
    for (const open of [
      () => openConfirm({ title: "Sure?", labels: { confirm: "Yes", cancel: "No" } }),
      () => openNotice({ title: "FYI", closeLabel: "Got it" }),
    ]) {
      act(() => void open());
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByRole("button", { name: close })).toBeTruthy();
      act(() => modals.closeAll());
    }
  });

  it("is named on a drawer and a notification", async () => {
    await switchLocale(locale);
    render(app(<Drawer opened onClose={() => {}} title="Side" />));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: close })).toBeTruthy();
    act(() => void notifications.show({ message: "Saved" }));
    const toast = (await screen.findByText("Saved")).closest('[role="alert"]') as HTMLElement;
    expect(within(toast).getByRole("button", { name: close, hidden: true })).toBeTruthy();
  });

  it("is named on a pager's and a calendar's arrows", async () => {
    await switchLocale(locale);
    const pager = render(app(<Pagination total={3} />));
    expect(screen.getByRole("button", { name: previous })).toBeTruthy();
    expect(screen.getByRole("button", { name: next })).toBeTruthy();
    pager.unmount();
    render(app(<DatePicker />));
    expect(screen.getByRole("button", { name: previous })).toBeTruthy();
    expect(screen.getByRole("button", { name: next })).toBeTruthy();
  });
});
