import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { type Attempt, setKey, takeKey } from "./api";
import { type Report, summary } from "./report";
import { EVERY } from "./StackView";

const REPORT: Report = {
  name: "shop",
  environment: "dev",
  outcome: "fail",
  services: [
    {
      service: "app",
      container: "shop-app-1",
      version: "1.4.0",
      state: "running",
      health: "healthy",
      since: "Up 3 days (healthy)",
      ports: [8080],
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
const STACK = {
  number: 0,
  name: "shop",
  environment: "dev",
  version: "1.4.0",
  can_update: true,
  can_restore: false,
};
const IDLE = {
  id: 0,
  title: "",
  started: 0,
  finished: null,
  running: false,
  question: null,
  lines: [],
  next: 0,
  problem: null,
};

type Give = unknown | ((body: unknown) => unknown);
let server: Record<string, Give>;
let posted: { path: string; body: unknown }[];

beforeEach(() => {
  // jsdom knows the element, not how it opens.
  HTMLDialogElement.prototype.showModal ??= function show(this: HTMLDialogElement) {
    this.open = true;
  };
  setKey("ab");
  posted = [];
  server = {
    stacks: [STACK, { ...STACK, number: 1, name: "blog", can_update: false }],
    "stacks/0/status": REPORT,
    "stacks/0/usage": [{ name: "shop-app-1", cpu: "0.07%", memory: "21MiB / 7.6GiB" }],
    "stacks/0/history": { attempts: [] },
    "stacks/0/job": IDLE,
    "stacks/0/jobs": [],
    "stacks/1/status": { ...REPORT, name: "blog", services: undefined, outcome: "unknown" },
    "stacks/1/usage": [],
    "stacks/1/history": { attempts: [] },
    "stacks/1/job": IDLE,
    "stacks/1/jobs": [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      // The server takes nothing else.
      if (!url.startsWith("api/v1/")) throw new Error(`not the API: ${url}`);
      if (init.body) expect(init.headers).toMatchObject({ "Content-Type": "application/json" });
      const path = url.replace("api/v1/", "").split("?")[0] ?? "";
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      if (body) posted.push({ path, body });
      const give = server[path];
      if (give === undefined) throw new TypeError("gone");
      const value = typeof give === "function" ? await give(body) : give;
      return value instanceof Response ? value : new Response(JSON.stringify(value));
    }),
  );
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => fireEvent.click(button(name));
const shown = async () => {
  render(<App />);
  await screen.findByText("shop-app-1");
  await waitFor(() => expect(button("Stop all").disabled).toBe(false));
};

describe("the key", () => {
  it("moves from the link into the browser", async () => {
    history.replaceState(null, "", "/#key=cafe");
    takeKey();
    expect(location.hash).toBe("");
    render(<App />);
    await screen.findByText("shop-app-1");
    expect(localStorage.getItem("orcargo.key")).toBe("cafe");
  });

  it("that works is not lost to a link with a wrong one", async () => {
    localStorage.setItem("orcargo.key", "cafe");
    server.stacks = () => {
      const [, init] = vi.mocked(fetch).mock.lastCall as unknown as [string, RequestInit];
      const good = JSON.stringify(init.headers).includes("cafe");
      return good ? [STACK] : new Response("401 Unauthorized", { status: 401 });
    };
    history.replaceState(null, "", "/#key=0");
    takeKey();
    render(<App />);
    await screen.findByText("shop-app-1");
    expect(localStorage.getItem("orcargo.key")).toBe("cafe");
  });

  it("is asked for when it is wrong, and may come as the whole link", async () => {
    server.stacks = new Response("401 Unauthorized", { status: 401 });
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Link or key"), {
      target: { value: "http://127.0.0.1:7410/#key=beef" },
    });
    server.stacks = [STACK];
    click("Open");
    await screen.findByText("shop-app-1");
    const [, init] = vi.mocked(fetch).mock.lastCall as unknown as [string, RequestInit];
    expect(init.headers).toEqual({ Authorization: "Bearer beef" });
  });
});

describe("a stack", () => {
  it("shows services, what they use, their address, and what was not checked", async () => {
    await shown();
    await screen.findByText(/21MiB/);
    expect(screen.getByRole("link", { name: ":8080" }).getAttribute("href")).toBe(
      "http://localhost:8080",
    );
    expect(screen.getByText("1 to fix, 1 not checked.")).toBeTruthy();
    expect(screen.getByText("Not checked")).toBeTruthy();
  });

  it("shows the other stack", async () => {
    await shown();
    click(/blog/);
    await screen.findByText(/Updates are not set up/);
    expect(screen.queryByText("shop-app-1")).toBeNull();
    expect(screen.queryByRole("button", { name: "Update…" })).toBeNull();
  });

  it("asks by the number of a stack, and shows why one cannot be used", async () => {
    server.stacks = [
      { ...STACK, name: "gone", number: 4, problem: "the folder is not there" },
      { ...STACK, name: "blog", number: 1 },
    ];
    render(<App />);
    await screen.findByText("the folder is not there");
    expect(screen.queryByRole("button", { name: "Update…" })).toBeNull();
    click(/blog/);
    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain("api/v1/stacks/1/status"),
    );
  });

  it("offers nothing on top of an old answer, and does not show it as good", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await shown();
    server["stacks/0/status"] = undefined;
    await act(() => vi.advanceTimersByTimeAsync(EVERY));
    await screen.findByText("This may no longer be true");
    expect(screen.getByText("Old")).toBeTruthy();
    for (const name of ["Start all", "Stop all", "Update…", "Restart shop-app-1", "Start jobs"]) {
      expect(button(name).disabled, name).toBe(true);
    }
  });

  it("starts at once, and asks before it stops", async () => {
    server["stacks/0/act"] = { id: 1 };
    await shown();
    click("Start jobs");
    await waitFor(() =>
      expect(posted).toEqual([{ path: "stacks/0/act", body: { do: "start", name: "jobs" } }]),
    );
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("Close"));
    click("Stop shop-app-1");
    expect(posted).toHaveLength(1);
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Stop"));
    await waitFor(() => expect(posted[1]?.body).toEqual({ do: "stop", name: "shop-app-1" }));
  });

  it("says when another change runs already", async () => {
    server["stacks/0/act"] = () => new Response('"Update to 2" still runs', { status: 409 });
    await shown();
    click("Start all");
    await screen.findByText('"Update to 2" still runs');
  });
});

describe("a change", () => {
  it("shows its lines, asks, and ends with a failure in full", async () => {
    server["stacks/0/act"] = { id: 1 };
    const asks = {
      ...IDLE,
      id: 1,
      title: "Update to 1.5.0",
      running: true,
      question: { number: 1, text: "The stack may stop during the update. Go on?" },
      lines: ["checking"],
      next: 1,
    };
    await shown();
    server["stacks/0/job"] = asks;
    click("Update…");
    fireEvent.change(screen.getByLabelText("To version"), { target: { value: "1.5.0" } });
    fireEvent.submit(screen.getByLabelText("To version"));
    await screen.findByText(/The stack may stop during the update/);
    expect(posted[0]?.body).toEqual({ do: "update", version: "1.5.0" });
    server["stacks/0/reply"] = () => {
      server["stacks/0/job"] = {
        ...asks,
        running: false,
        question: null,
        lines: ["migrating"],
        next: 2,
        problem: "`migrate` failed",
      };
      return {};
    };
    click("Yes, go on");
    await screen.findByText("`migrate` failed");
    expect(posted[1]?.body).toEqual({ job: 1, question: 1, yes: true });
    expect(screen.getByText(/checking\s+migrating/)).toBeTruthy();
  });

  it("makes what was seen before it old, until the stack was seen again", async () => {
    server["stacks/0/act"] = { id: 1 };
    server["stacks/0/job"] = { ...IDLE, id: 1, title: "Start everything" };
    await shown();
    let answer = (_: Response) => {};
    server["stacks/0/status"] = () => new Promise<Response>((give) => (answer = give));
    click("Start all");
    await screen.findByText("Done");
    expect(screen.queryByText("1 to fix, 1 not checked.")).toBeNull();
    expect(screen.getByText("Old")).toBeTruthy();
    answer(new Response(JSON.stringify({ ...REPORT, services: [], findings: [] })));
    await screen.findByText("Everything is good.");
  });

  it("that another page began can be opened here", async () => {
    server["stacks/0/job"] = { ...IDLE, id: 3, title: "Stop everything", running: true };
    render(<App />);
    await screen.findByText("Stop everything is running");
    expect(button("Start all").disabled).toBe(true);
    click("Show it");
    expect(await screen.findByRole("dialog", { name: "Stop everything" })).toBeTruthy();
  });
});

describe("the activity", () => {
  it("tells what was done, and keeps what it showed", async () => {
    const cut = { ...IDLE, id: 4, title: "Update to 1.5.0", started: 100, problem: "it stopped" };
    server["stacks/0/jobs"] = [cut];
    await shown();
    await screen.findByText("Interrupted");
    server["stacks/0/job"] = { ...cut, lines: ["migrating"], next: 1 };
    fireEvent.click(await screen.findByRole("button", { name: /^Output of Update to 1.5.0/ }));
    await screen.findByText("migrating");
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("&id=4"))).toBe(true);
  });
});

describe("after a failed migration", () => {
  const failed: Attempt = {
    kind: "update",
    from: "1.4.0",
    to: "1.5.0",
    started: 100,
    before: 110,
    finished: 120,
    ending: "failed",
    message: "it broke",
  };

  it("nothing starts by hand, and going back makes the person choose about the data", async () => {
    server["stacks/0/history"] = { attempts: [failed] };
    server["stacks/0/act"] = { id: 1 };
    render(<App />);
    await screen.findByText("The update to 1.5.0 did not finish");
    await waitFor(() => expect(button("Stop all").disabled).toBe(false));
    expect(button("Start all").disabled).toBe(true);
    expect(button("Start jobs").disabled).toBe(true);
    click("Go back to 1.4.0…");
    // This stack has no steps that put the database back.
    expect(button("Go back, lose what is newer").disabled).toBe(true);
    click("Go back, keep the data");
    await waitFor(() => expect(posted[0]?.body).toEqual({ do: "rollback", database: "keep" }));
  });
});

describe("a log", () => {
  it("shows the lines with the words asked for", async () => {
    server["stacks/0/logs"] = [
      { time: "2026-12-25T10:00:00.000000000Z", text: "all good" },
      { time: "2026-12-25T10:00:01.000000000Z", text: "Error: no" },
    ];
    await shown();
    click("Log of shop-app-1");
    await screen.findByText("all good");
    fireEvent.change(screen.getByLabelText("Only lines with"), { target: { value: "error" } });
    expect(screen.queryByText("all good")).toBeNull();
    expect(screen.getByText("Error: no")).toBeTruthy();
  });
});

it("sums up in the words of the command", () => {
  expect(summary({ ...REPORT, services: undefined, findings: [] })).toBe("Everything is good.");
});
