import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Report, summary } from "./report";
import { EVERY_MS, StatusPage } from "./StatusPage";

const REPORT: Report = {
  name: "shop",
  environment: "production",
  outcome: "fail",
  services: [
    {
      service: "app",
      container: "shop-app-1",
      version: "1.4.0",
      state: "running",
      health: "healthy",
      since: "Up 3 days (healthy)",
      outcome: "ok",
    },
    {
      service: "jobs",
      container: "",
      version: "-",
      state: "not started",
      health: "-",
      since: "",
      outcome: "fail",
    },
  ],
  findings: [{ label: "backup", outcome: "unknown", detail: "no backup command is set" }],
};

const answer = (report: Report) => new Response(JSON.stringify(report));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the status page", () => {
  it("shows every service and finding, and says what was not checked", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer(REPORT)));
    render(<StatusPage />);
    await screen.findByText("shop-app-1");
    expect(screen.getByText("jobs")).toBeTruthy();
    expect(screen.getByText("not started")).toBeTruthy();
    expect(screen.getByText("Not checked")).toBeTruthy();
    expect(screen.getByText("1 to fix, 1 not checked.")).toBeTruthy();
  });

  it("does not show an old answer as good", async () => {
    const good: Report = { ...REPORT, outcome: "ok", services: [], findings: [] };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(answer(good)).mockRejectedValue(new TypeError("gone")),
    );
    render(<StatusPage />);
    await screen.findByText("Good");
    fireEvent.click(screen.getByRole("button"));
    await screen.findByText("Mobydock gives no answer");
    expect(screen.queryByText("Good")).toBeNull();
    expect(screen.getByText("Old")).toBeTruthy();
  });

  it("treats a refusal as no answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("no", { status: 403 })));
    render(<StatusPage />);
    await screen.findByText("Mobydock gives no answer");
  });

  it("looks again by itself", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockImplementation(async () => answer(REPORT));
    vi.stubGlobal("fetch", fetch);
    render(<StatusPage />);
    await act(() => vi.advanceTimersByTimeAsync(EVERY_MS));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("sums up in the words of the command", () => {
    expect(summary({ ...REPORT, services: undefined, findings: [] })).toBe("Everything is good.");
  });
});
