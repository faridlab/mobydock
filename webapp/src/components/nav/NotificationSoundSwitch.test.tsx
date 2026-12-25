import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetI18n, setLocale } from "@/lib/i18n";
import * as sound from "@/lib/notificationSound";
import { NotificationSoundSwitch } from "./NotificationSoundSwitch";

afterEach(() => {
  cleanup();
  sound.resetNotificationSound();
  resetI18n();
  vi.restoreAllMocks();
});

const draw = () =>
  render(
    <MantineProvider>
      <NotificationSoundSwitch />
    </MantineProvider>,
  );

describe("the notification sound switch", () => {
  it("starts off, turns the sound on with a preview, and turns it off again", () => {
    const play = vi.spyOn(sound, "playNotificationSound").mockImplementation(() => {});
    draw();
    const box = screen.getByRole("switch") as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(sound.getNotificationSound()).toBe(true);
    expect(box.checked).toBe(true);
    expect(play).toHaveBeenCalledWith({ force: true });
    fireEvent.click(box);
    expect(sound.getNotificationSound()).toBe(false);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("says what it does in English and in Indonesian", () => {
    draw();
    expect(screen.getByText("Sound for new notifications")).toBeTruthy();
    cleanup();
    setLocale("id");
    draw();
    expect(screen.getByText("Suara untuk pemberitahuan baru")).toBeTruthy();
  });
});
