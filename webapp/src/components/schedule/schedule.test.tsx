import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { CAMPAIGN_NOW, campaign } from "@/test/fixtures";
import { readInstant, SCHEDULE_TONES, ScheduleBadge, scheduleState } from "./index";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const stateOf = (over: Parameters<typeof campaign>[0], options = {}) => {
  const row = campaign(over);
  return scheduleState(
    { starts: row.starts_at, ends: row.ends_at, off: !row.is_visible },
    { now: CAMPAIGN_NOW, ...options },
  );
};

describe("scheduleState", () => {
  it("is live inside the window, and on a side that has no date", () => {
    expect(stateOf({})).toBe("live");
    expect(stateOf({ starts_at: null })).toBe("live");
    expect(stateOf({ ends_at: null })).toBe("live");
    expect(stateOf({ starts_at: null, ends_at: null })).toBe("live");
  });

  it("is scheduled while the start is still to come", () => {
    expect(stateOf({ starts_at: "2026-11-23T00:00:00Z" })).toBe("scheduled");
  });

  it("has ended once the end has passed, the end itself already being over", () => {
    expect(stateOf({ ends_at: "2026-11-21T00:00:00Z" })).toBe("ended");
    expect(stateOf({ ends_at: "2026-11-22T03:00:00Z" })).toBe("ended");
  });

  it("reads an end that has passed before a start still to come", () => {
    expect(stateOf({ starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-11-01T00:00:00Z" })).toBe(
      "ended",
    );
  });

  it("is off whenever the switch is off, whatever the dates say", () => {
    expect(stateOf({ is_visible: false })).toBe("off");
    expect(stateOf({ is_visible: false, ends_at: "2026-11-01T00:00:00Z" })).toBe("off");
    expect(stateOf({ is_visible: false, starts_at: "2026-12-01T00:00:00Z" })).toBe("off");
  });

  it("ignores a date it cannot read", () => {
    expect(stateOf({ starts_at: "soon", ends_at: "" })).toBe("live");
  });

  it("judges against now when no moment is given", () => {
    const day = 86_400_000;
    const around = { starts: Date.now() - day, ends: Date.now() + day };
    expect(scheduleState(around)).toBe("live");
    expect(scheduleState({ starts: Date.now() + day })).toBe("scheduled");
    expect(scheduleState({ ends: Date.now() - day })).toBe("ended");
  });

  it("takes a moment as a date as well as a number", () => {
    expect(scheduleState({ ends: "2026-11-21T00:00:00Z" }, { now: new Date(CAMPAIGN_NOW) })).toBe(
      "ended",
    );
  });

  describe("extension points", () => {
    it("lets an ended record that is also switched off read ended (endedFirst)", () => {
      const row = { is_visible: false, ends_at: "2026-11-01T00:00:00Z" };
      expect(stateOf(row)).toBe("off");
      expect(stateOf(row, { endedFirst: true })).toBe("ended");
      expect(stateOf({ is_visible: false }, { endedFirst: true })).toBe("off");
    });

    it("reads instants a product stores in its own form (parse)", () => {
      // A service that sends "2026-11-26 03:00:00" and means UTC.
      const utc = (v: unknown) =>
        typeof v === "string" && v !== "" ? Date.parse(`${v.replace(" ", "T")}Z`) : null;
      const window = { starts: "2026-11-26 03:00:00", ends: "2026-12-26 03:00:00" };
      expect(scheduleState(window, { now: CAMPAIGN_NOW, parse: utc })).toBe("scheduled");
      expect(scheduleState(window, { now: Date.parse("2026-12-27T00:00:00Z"), parse: utc })).toBe(
        "ended",
      );
    });
  });
});

describe("readInstant", () => {
  it("reads strings, dates and numbers, and nothing else", () => {
    expect(readInstant("2026-11-22T03:00:00Z")).toBe(CAMPAIGN_NOW);
    expect(readInstant(new Date(CAMPAIGN_NOW))).toBe(CAMPAIGN_NOW);
    expect(readInstant(CAMPAIGN_NOW)).toBe(CAMPAIGN_NOW);
    expect(readInstant(null)).toBeNull();
    expect(readInstant(undefined)).toBeNull();
    expect(readInstant("")).toBeNull();
    expect(readInstant("not a date")).toBeNull();
    expect(readInstant(new Date("nope"))).toBeNull();
    expect(readInstant(Number.NaN)).toBeNull();
    expect(readInstant({})).toBeNull();
  });
});

const show = (node: React.ReactNode) =>
  render(<MantineProvider env="test">{node}</MantineProvider>);

describe("ScheduleBadge", () => {
  it("says each state in the language's words", () => {
    for (const [state, word] of [
      ["live", "Live"],
      ["scheduled", "Scheduled"],
      ["ended", "Ended"],
      ["off", "Off"],
    ] as const) {
      show(<ScheduleBadge state={state} />);
      expect(screen.getByText(word)).toBeTruthy();
      cleanup();
    }
    setLocale("id");
    show(<ScheduleBadge state="scheduled" />);
    expect(screen.getByText("Terjadwal")).toBeTruthy();
  });

  it("is green when live, blue when waiting, and grey when nothing runs, by default", () => {
    expect(SCHEDULE_TONES).toEqual({
      live: "good",
      scheduled: "info",
      ended: "neutral",
      off: "neutral",
    });
  });

  it("takes a product's words for the states it names (words), leaving the others", () => {
    show(
      <>
        <ScheduleBadge state="live" words={{ live: "On air" }} />
        <ScheduleBadge state="ended" words={{ live: "On air" }} />
      </>,
    );
    expect(screen.getByText("On air")).toBeTruthy();
    expect(screen.getByText("Ended")).toBeTruthy();
  });

  it("takes a product's tone for a state (tones)", () => {
    const { container } = show(
      <>
        <ScheduleBadge state="scheduled" />
        <ScheduleBadge state="scheduled" tones={{ scheduled: "warn" }} />
      </>,
    );
    const [plain, warm] = Array.from(container.querySelectorAll("span[style*='border-radius']"));
    expect(plain.getAttribute("style")).not.toBe(warm.getAttribute("style"));
  });
});
