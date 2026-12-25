import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetTimezone, setTimezone } from "@/lib/format";
import { sinceLabel, WaitCard } from "./WaitCard";

afterEach(() => {
  cleanup();
  resetTimezone();
});

describe("sinceLabel", () => {
  beforeEach(() => setTimezone("Asia/Jakarta"));
  // 09:00 on 24 September in Jakarta, whatever zone the machine is in.
  const now = new Date("2026-09-24T02:00:00Z");

  it("counts calendar days, so last night reads as yesterday this morning", () => {
    expect(sinceLabel("2026-09-23T16:30:00Z", now)).toBe("yesterday");
  });

  it("says today for anything earlier the same day", () => {
    expect(sinceLabel("2026-09-23T17:30:00Z", now)).toBe("today");
  });

  it("counts days beyond yesterday", () => {
    expect(sinceLabel("2026-09-19", now)).toBe("5 days ago");
  });

  it("is empty for a missing or unreadable date rather than guessing", () => {
    expect(sinceLabel(null, now)).toBe("");
    expect(sinceLabel("not a date", now)).toBe("");
  });
});

describe("WaitCard", () => {
  it("says who holds the turn, since when, and what happens next", () => {
    render(
      <WaitCard
        title="Waiting on Rina Wati"
        sub="September 2026 was sent 2 days ago."
        meta="If it comes back to you, it opens here again for editing."
      />,
    );
    const card = screen.getByRole("region", { name: "Waiting on someone else" });
    expect(card.textContent).toContain("Waiting on Rina Wati");
    expect(card.textContent).toContain("sent 2 days ago");
    expect(card.textContent).toContain("opens here again");
  });
});
