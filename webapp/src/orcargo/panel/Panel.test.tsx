import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AT_ONCE, request, sendWith } from "../api";
import { Root } from "../Root";
import { arrived, forgetArrival, takeCode } from "./arrival";
import { ME_EVERY } from "./Panel";
import { routeOf } from "./route";
import type { Role } from "./session";

type Give = unknown | ((body: unknown) => unknown);
let server: Record<string, Give>;
let asked: { what: string; body: unknown; bearer: string | undefined }[];

const refused = (status: number, text: string, headers?: Record<string, string>) => () =>
  new Response(text, { status, headers });

const me = (role: Role, more: object = {}) => ({
  id: 1,
  name: "ann",
  role,
  authenticator: false,
  must_set_up: false,
  terminal_link_until: null,
  sessions: [{ id: 1, made: 100, seen: 100, current: true }],
  ...more,
});

const STACK = {
  number: 3,
  name: "shop",
  environment: "dev",
  version: "1.4.0",
  can_update: true,
  can_restore: false,
};
const REPORT = {
  name: "shop",
  environment: "dev",
  outcome: "ok",
  services: [
    {
      service: "app",
      container: "shop-app-1",
      version: "1.4.0",
      state: "running",
      health: "healthy",
      since: "Up 3 days",
      outcome: "ok",
    },
  ],
  findings: [],
};
const PEOPLE = [
  {
    id: 1,
    name: "ann",
    role: "admin",
    authenticator: false,
    invited: false,
    shut_out: false,
    seen: 100,
  },
  {
    id: 2,
    name: "bob",
    role: "owner",
    authenticator: true,
    invited: false,
    shut_out: false,
    seen: 100,
  },
  {
    id: 3,
    name: "cat",
    role: "operator",
    authenticator: false,
    invited: false,
    shut_out: false,
    seen: 100,
  },
  {
    id: 4,
    name: "new.one",
    role: "viewer",
    authenticator: false,
    invited: true,
    shut_out: false,
    seen: null,
  },
];

beforeEach(() => {
  // jsdom knows the element, not how it opens.
  HTMLDialogElement.prototype.showModal ??= function show(this: HTMLDialogElement) {
    this.open = true;
  };
  asked = [];
  server = {
    "GET hello": { mode: "people", setup: false },
    "GET me": me("viewer"),
    "GET stacks": [STACK],
    "GET stacks/3/status": REPORT,
    "GET stacks/3/usage": [],
    "GET stacks/3/history": { attempts: [] },
    "GET stacks/3/jobs": [],
    "GET stacks/3/job": {
      id: 0,
      title: "",
      started: 0,
      finished: null,
      running: false,
      question: null,
      lines: [],
      next: 0,
      problem: null,
    },
    "GET problems": [],
    "GET activity": { entries: [], next: null, unread: [] },
    "GET people": PEOPLE,
    "GET keys": [],
    "GET settings": { authenticator_required: false, would_stop: { people: 2, keys: 1 } },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = url.replace("api/v1/", "").split("?")[0] ?? "";
      const what = `${init.method} ${path}`;
      const headers = init.headers as Record<string, string>;
      if (init.method !== "GET") expect(headers["Content-Type"]).toBe("application/json");
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      asked.push({ what, body, bearer: headers.Authorization?.replace("Bearer ", "") });
      const give = server[what];
      if (give === undefined) return new Response("there is nothing here", { status: 404 });
      const value = typeof give === "function" ? await give(body) : give;
      return value instanceof Response ? value : new Response(JSON.stringify(value));
    }),
  );
});

afterEach(() => {
  cleanup();
  forgetArrival();
  sendWith(null);
  localStorage.clear();
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => fireEvent.click(button(name));
const none = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).toBeNull();
const type = (
  label: string | RegExp,
  value: string,
  within_ = screen as Pick<typeof screen, "getByLabelText">,
) => fireEvent.change(within_.getByLabelText(label), { target: { value } });
const sent = (what: string) => asked.filter((one) => one.what === what);
const dialog = () => within(screen.getAllByRole("dialog").at(-1) as HTMLElement);

/** The page of somebody who signed in before, at an address. */
async function signedIn(role: Role, at = "", more: object = {}) {
  localStorage.setItem("orcargo.session", "s1");
  server["GET me"] = me(role, more);
  history.replaceState(null, "", `/${at}`);
  render(<Root />);
  await screen.findByRole("navigation", { name: "Menu" });
}

describe("which page", () => {
  it("is the one with a key for orcargo web", async () => {
    server["GET hello"] = { mode: "key", setup: false };
    server["GET stacks"] = refused(401, "401 Unauthorized");
    render(<Root />);
    await screen.findByLabelText("Link or key");
  });

  it("asks to sign in for a panel, and says what to run when nobody has an account", async () => {
    render(<Root />);
    await screen.findByRole("button", { name: "Sign in" });
    cleanup();
    server["GET hello"] = { mode: "people", setup: true };
    render(<Root />);
    await screen.findByText("orcargo setup-link");
    none("Sign in");
  });
});

describe("signing in", () => {
  const signIn = async () => {
    render(<Root />);
    await screen.findByLabelText("Name");
    type("Name", "ann");
    type("Password", "a long password");
    click("Sign in");
  };

  it("asks for a code only when the server does, and keeps the session and the browser token", async () => {
    server["POST session"] = (body: unknown) =>
      (body as { code?: string }).code ? { token: "s1", device: "d1" } : { needs: "code" };
    await signIn();
    fireEvent.change(await screen.findByLabelText(/Code of/), { target: { value: "123 456" } });
    click("Sign in");
    await screen.findByRole("navigation", { name: "Menu" });
    expect(sent("POST session")[1]?.body).toEqual({
      name: "ann",
      password: "a long password",
      code: "123456",
    });
    expect({ ...localStorage }).toEqual({ "orcargo.session": "s1", "orcargo.device": "d1" });
    expect(sent("GET me")[0]?.bearer).toBe("s1");
  });

  it("sends the browser token it kept", async () => {
    localStorage.setItem("orcargo.device", "d0");
    server["POST session"] = refused(401, "the name, the password or the code is wrong");
    await signIn();
    await screen.findByText("The name, the password or the code is wrong.");
    expect(sent("POST session")[0]?.body).toMatchObject({ device: "d0" });
  });

  it("counts down the time to wait", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server["POST session"] = refused(429, "wait 3 seconds, then try again", { "Retry-After": "3" });
    await signIn();
    await screen.findByText(/Try again in 3 seconds/);
    expect(button("Sign in").disabled).toBe(true);
    const pass = async (times: number) => {
      for (let step = 0; step < times; step += 1) {
        await act(() => vi.advanceTimersByTimeAsync(300));
      }
    };
    await pass(7);
    expect(screen.getByText(/Try again in 1 second\./)).toBeTruthy();
    await pass(5);
    expect(button("Sign in").disabled).toBe(false);
  });

  it("tries again by itself while the panel is busy, and tells that apart from a wrong password", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server["POST session"] = refused(503, "too many");
    await signIn();
    await screen.findByText("The panel is busy. Trying again…");
    for (let step = 0; step < 20; step += 1) {
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
    await screen.findByText(/Nothing was wrong with what you typed/);
    expect(sent("POST session").length).toBeGreaterThan(3);
    expect(screen.queryByText(/is wrong\./)).toBeNull();
  });

  it("is let in when the panel stops being busy", async () => {
    let tries = 0;
    server["POST session"] = () => {
      tries += 1;
      return tries < 2 ? new Response("busy", { status: 503 }) : { token: "s1", device: "d1" };
    };
    await signIn();
    await screen.findByRole("navigation", { name: "Menu" }, { timeout: 4000 });
  });
});

describe("a link", () => {
  const arriveWith = async (hash: string) => {
    history.replaceState(null, "", `/${hash}`);
    takeCode();
    expect(location.hash).toBe("");
    render(<Root />);
  };

  it("makes the first account", async () => {
    server["GET hello"] = { mode: "people", setup: true };
    server["POST link/look"] = { kind: "first_owner", name: null, role: "owner" };
    server["POST setup"] = { token: "s1", device: "d1" };
    server["GET me"] = me("owner");
    await arriveWith("#setup=abc");
    await screen.findByRole("heading", { name: "Make the first account" });
    type("Name", "ann");
    type("Password", "a long password");
    type("Password, once more", "a long password");
    click("Make the account");
    await screen.findByRole("navigation", { name: "Menu" });
    expect(sent("POST setup")[0]?.body).toEqual({
      code: "abc",
      name: "ann",
      password: "a long password",
    });
    expect(arrived()).toBeNull();
    expect(JSON.stringify({ ...localStorage })).not.toContain("abc");
  });

  it("starts at the password, and after it at the screen", async () => {
    server["POST link/look"] = { kind: "invitation", name: "olga", role: "operator" };
    server["POST link"] = { token: "s2", device: "d2" };
    history.replaceState(null, "", "/#link=c0de");
    takeCode();
    render(<Root />);
    const password = await screen.findByLabelText("Password");
    expect(document.activeElement).toBe(password);
    type("Password", "a passphrase of words");
    type("Password, once more", "a passphrase of words");
    click("Save and sign in");
    await screen.findByRole("heading", { name: "Stacks" });
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("lets an invited person choose a password, twice the same", async () => {
    server["POST link/look"] = { kind: "invitation", name: "vic", role: "viewer" };
    server["POST link"] = { token: "s2", device: "d2" };
    await arriveWith("#link=xyz");
    await screen.findByText(/invited as vic, with the role of viewer/);
    type("Password", "a long password");
    type("Password, once more", "another long one!");
    const again = screen.getByLabelText("Password, once more") as HTMLInputElement;
    expect(again.validity.customError).toBe(true);
    type("Password, once more", "a long password");
    expect(again.validity.customError).toBe(false);
    click("Save and sign in");
    await screen.findByRole("navigation", { name: "Menu" });
    expect(sent("POST link")[0]?.body).toEqual({ code: "xyz", password: "a long password" });
  });

  it("says what a reset ends", async () => {
    server["POST link/look"] = { kind: "reset", name: "cat", role: "operator" };
    await arriveWith("#link=xyz");
    await screen.findByRole("heading", { name: "Choose a new password" });
    expect(screen.getByText(/It ends your old password/)).toBeTruthy();
  });

  it("that was used by an answer which got lost says the password may be set", async () => {
    server["POST link/look"] = { kind: "invitation", name: "vic", role: "viewer" };
    server["POST link"] = refused(410, "this link does not work any more");
    await arriveWith("#link=xyz");
    await screen.findByLabelText("Password");
    type("Password", "a long password");
    type("Password, once more", "a long password");
    click("Save and sign in");
    await screen.findByText(/it may be set already/);
    click("Go to sign-in");
    await screen.findByRole("button", { name: "Sign in" });
  });

  it("that is dead says so and what to do", async () => {
    server["POST link/look"] = refused(410, "this link does not work any more");
    await arriveWith("#link=old");
    await screen.findByRole("heading", { name: "This link does not work" });
    expect(screen.getByText("orcargo reset-password")).toBeTruthy();
    click("Go to sign-in");
    await screen.findByRole("button", { name: "Sign in" });
    cleanup();
    await arriveWith("#setup=old");
    await screen.findByText("orcargo setup-link");
  });
});

describe("the menu and the roles", () => {
  it.each([
    ["viewer", false],
    ["operator", false],
    ["admin", true],
    ["owner", true],
  ] as const)("offers to a %s what it may", async (role, admin) => {
    await signedIn(role);
    const menu = within(screen.getByRole("navigation", { name: "Menu" }));
    for (const name of ["Stacks", "Activity", "Problems", "My account"]) {
      expect(menu.getByRole("link", { name })).toBeTruthy();
    }
    for (const name of ["People", "Settings"]) {
      expect(menu.queryByRole("link", { name }) !== null).toBe(admin);
    }
    expect(screen.getByText(role)).toBeTruthy();
    // The rarest act is not on the list, only on the page of the stack.
    fireEvent.click(await screen.findByRole("link", { name: "shop dev" }));
    none(/off the list/);
    act(() => {
      location.hash = "#/stacks/3";
    });
    await screen.findByRole("heading", { name: "shop, dev" });
    expect(screen.queryByRole("button", { name: /off the list/ }) !== null).toBe(admin);
  });

  it("does not open the people of others for an operator", async () => {
    await signedIn("operator", "#/people");
    await screen.findByText("Your role does not allow this");
    expect(sent("GET people")).toEqual([]);
  });

  it("gives a viewer no button that changes a stack, and no logs", async () => {
    server["GET stacks/3/jobs"] = [
      {
        id: 2,
        title: "Stop everything",
        started: 100,
        finished: null,
        running: true,
        problem: null,
      },
    ];
    await signedIn("viewer", "#/stacks/3/change/2");
    await screen.findByText("shop-app-1");
    await screen.findByText("Stop everything is running");
    for (const name of [
      "Start all",
      "Stop all",
      "Update…",
      "Check",
      "Show it",
      "Log of shop-app-1",
      "Stop shop-app-1",
      "Restart shop-app-1",
      /^Output of/,
    ]) {
      none(name);
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent("GET stacks/3/job")).toEqual([]);
  });

  it("gives an operator the buttons of a stack", async () => {
    await signedIn("operator", "#/stacks/3");
    await screen.findByText("shop-app-1");
    for (const name of ["Start all", "Stop all", "Update…", "Check", "Log of shop-app-1"]) {
      expect(button(name)).toBeTruthy();
    }
  });

  it("takes the buttons away when the role is lowered", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await signedIn("operator", "#/stacks/3");
    await screen.findByText("shop-app-1");
    server["GET me"] = me("viewer");
    await act(() => vi.advanceTimersByTimeAsync(ME_EVERY));
    await waitFor(() => none("Stop all"));
    expect(screen.getByText("viewer")).toBeTruthy();
  });

  it("keeps the session when the panel cannot say who asks", async () => {
    await signedIn("operator", "#/activity");
    server["GET activity"] = refused(503, "the panel cannot say who you are at the moment");
    click("Look again");
    await screen.findByText("the panel cannot say who you are at the moment");
    expect(localStorage.getItem("orcargo.session")).toBe("s1");
    expect(screen.getByRole("navigation", { name: "Menu" })).toBeTruthy();
  });

  it("waits as told before it asks again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await signedIn("viewer");
    server["GET me"] = refused(429, "too many at once", { "Retry-After": "40" });
    const before = sent("GET me").length;
    await act(() => vi.advanceTimersByTimeAsync(ME_EVERY));
    expect(sent("GET me")).toHaveLength(before + 1);
    await act(() => vi.advanceTimersByTimeAsync(ME_EVERY));
    expect(sent("GET me")).toHaveLength(before + 1);
    expect(screen.getByRole("navigation", { name: "Menu" })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(sent("GET me").length).toBeGreaterThan(before + 1);
  });

  it("asks nothing while its tab is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await signedIn("operator", "#/stacks/3");
    await screen.findByText("shop-app-1");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const before = asked.length;
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(asked).toHaveLength(before);
    hidden.mockRestore();
  });

  it("returns to sign-in when the session ends, and then to where the person was", async () => {
    await signedIn("operator", "#/activity");
    server["GET activity"] = refused(401, "401 Unauthorized");
    click("Look again");
    await screen.findByText("You are signed out");
    expect(localStorage.getItem("orcargo.session")).toBeNull();
    server["GET activity"] = { entries: [], next: null, unread: [] };
    server["POST session"] = { token: "s2", device: "d2" };
    type("Name", "ann");
    type("Password", "a long password");
    click("Sign in");
    await screen.findByRole("heading", { name: "Activity" });
    expect(location.hash).toBe("#/activity");
  });

  it("signs out", async () => {
    server["DELETE session"] = {};
    await signedIn("viewer");
    click("Sign out");
    await screen.findByRole("button", { name: "Sign in" });
    expect(sent("DELETE session")[0]?.bearer).toBe("s1");
    expect(localStorage.getItem("orcargo.session")).toBeNull();
  });
});

describe("an important act", () => {
  const takeOff = async (authenticator = false) => {
    let confirmed = false;
    server["DELETE stacks/3"] = () =>
      confirmed ? {} : new Response('{"needs":"confirm"}', { status: 403 });
    server["POST me/confirm"] = (body: unknown) => {
      const given = body as { password: string; code?: string };
      if (given.password !== "right password") return new Response("wrong", { status: 403 });
      confirmed = true;
      return {};
    };
    await signedIn("admin", "#/stacks/3", { authenticator });
    fireEvent.click(await screen.findByRole("button", { name: "Take off the list…" }));
    expect(dialog().getByText(/Nothing of the stack is touched/)).toBeTruthy();
    fireEvent.click(dialog().getByRole("button", { name: "Take it off" }));
    await screen.findByRole("dialog", { name: "Give your password again" });
  };

  it("asks for the password, and the code, and then does it once more", async () => {
    await takeOff(true);
    type("Password", "wrong password", dialog());
    type(/Code of/, "123456", dialog());
    fireEvent.click(dialog().getByRole("button", { name: "Go on" }));
    await screen.findByText("Wrong.");
    type("Password", "right password", dialog());
    fireEvent.click(dialog().getByRole("button", { name: "Go on" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent("DELETE stacks/3")).toHaveLength(2);
    expect(sent("POST me/confirm")[1]?.body).toEqual({
      password: "right password",
      code: "123456",
    });
  });

  it("is not done when the person closes the question", async () => {
    await takeOff();
    fireEvent.click(dialog().getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Give your password again" })).toBeNull(),
    );
    expect(sent("DELETE stacks/3")).toHaveLength(1);
  });

  it("signs out when too many wrong ones ended the session", async () => {
    await takeOff();
    server["POST me/confirm"] = refused(401, "sign in again");
    type("Password", "wrong password", dialog());
    fireEvent.click(dialog().getByRole("button", { name: "Go on" }));
    await screen.findByText("You are signed out");
  });

  it("counts down the wait", async () => {
    await takeOff();
    server["POST me/confirm"] = refused(429, "wait", { "Retry-After": "8" });
    type("Password", "right password", dialog());
    fireEvent.click(dialog().getByRole("button", { name: "Go on" }));
    await screen.findByText(/Try again in 8 seconds/);
  });
});

describe("many things to ask", () => {
  it("are asked a few at a time", async () => {
    let now = 0;
    let most = 0;
    const slow = async () => {
      now += 1;
      most = Math.max(most, now);
      await new Promise((done) => setTimeout(done, 5));
      now -= 1;
      return new Response("{}");
    };
    vi.stubGlobal("fetch", vi.fn(slow));
    await Promise.all(Array.from({ length: 20 }, () => request("me", "GET", "s1")));
    expect(most).toBe(AT_ONCE);
  });

  it("asks what runs programs of a stack in two rows, so a log does not wait for what is used", async () => {
    const sent: string[] = [];
    const done: (() => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        sent.push(url.replace("api/v1/stacks/3/", ""));
        await new Promise<void>((go) => done.push(go));
        return new Response("{}");
      }),
    );
    const all = ["status", "usage", "history", "logs?name=a", "check"].map((what) =>
      request(`stacks/3/${what}`, "GET", "s1"),
    );
    await waitFor(() => expect(sent).toHaveLength(3));
    // How it is comes first; one of each row, and what reads only files beside them.
    expect([...sent].sort()).toEqual(["history", "logs?name=a", "status"]);
    while (sent.length < 5 || done.length > 0) {
      done.shift()?.();
      await new Promise((go) => setTimeout(go, 1));
    }
    await Promise.all(all);
    expect(sent.indexOf("usage")).toBeGreaterThan(sent.indexOf("status"));
    expect(sent.indexOf("check")).toBeGreaterThan(sent.indexOf("logs?name=a"));
  });
});

describe("a required authenticator app", () => {
  it("is all that can be done until it is set up", async () => {
    server["POST me/authenticator"] = (body: unknown) => {
      if (!(body as { code?: string }).code) {
        return { secret: "ABCDEFGHIJKLMNOP", address: "otpauth://totp/orcargo:ann?secret=ABCD" };
      }
      server["GET me"] = me("admin", { authenticator: true });
      return {};
    };
    localStorage.setItem("orcargo.session", "s1");
    server["GET me"] = me("admin", { must_set_up: true });
    render(<Root />);
    await screen.findByRole("heading", { name: "Set up an authenticator app" });
    expect(screen.queryByRole("navigation", { name: "Menu" })).toBeNull();
    expect(sent("GET stacks")).toEqual([]);
    click("Set up an authenticator app");
    await screen.findByRole("img", { name: "Picture for your authenticator app" });
    expect(screen.getByText("ABCD EFGH IJKL MNOP")).toBeTruthy();
    type(/Code of/, "123456");
    click("Finish");
    await screen.findByRole("navigation", { name: "Menu" });
    expect(sent("POST me/authenticator")[1]?.body).toEqual({ code: "123456" });
  });

  it("is led to when an answer says so", async () => {
    await signedIn("viewer", "#/activity");
    server["GET me"] = me("viewer", { must_set_up: true });
    server["GET activity"] = refused(403, '{"needs":"authenticator"}');
    click("Look again");
    await screen.findByRole("heading", { name: "Set up an authenticator app" });
  });
});

describe("people", () => {
  it("offers to an admin only what it may, and nothing about themselves", async () => {
    await signedIn("admin", "#/people");
    await screen.findByRole("listitem", { name: "cat" });
    for (const name of ["ann", "bob"]) {
      expect(within(screen.getByRole("listitem", { name })).queryByRole("button")).toBeNull();
    }
    expect(
      within(screen.getByRole("listitem", { name: "cat" })).getAllByRole("button"),
      // Four for a wide screen, and the one that stands for them on a narrow one.
    ).toHaveLength(5);
    expect(button("New link for new.one")).toBeTruthy();
    click("Manage cat");
    const manage = dialog();
    expect(manage.getAllByRole("button").map((one) => one.textContent)).toEqual([
      "Close",
      "Role…",
      "Reset link…",
      "Shut out…",
      "Remove…",
    ]);
    fireEvent.click(manage.getByRole("button", { name: "Close" }));
    click("Change the role of cat");
    expect(
      dialog()
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["viewer", "operator"]);
  });

  it("offers to an owner every role for every other person", async () => {
    server["GET me"] = me("owner");
    await signedIn("owner", "#/people");
    await screen.findByRole("listitem", { name: "bob" });
    expect(button("Remove bob")).toBeTruthy();
    click("Change the role of bob");
    expect(dialog().getAllByRole("option")).toHaveLength(4);
  });

  it("invites, and shows the link once", async () => {
    server["POST people"] = { id: 5, code: "c0de" };
    await signedIn("admin", "#/people");
    click("Invite somebody…");
    type("Name", "vic", dialog());
    type("Role", "operator", dialog());
    fireEvent.click(dialog().getByRole("button", { name: "Invite" }));
    const link = (await screen.findByLabelText("Link")) as HTMLInputElement;
    expect(link.value).toBe(`${location.origin}/#link=c0de`);
    expect(screen.getByText(/works once, for 3 days/)).toBeTruthy();
    expect(sent("POST people")[0]?.body).toEqual({ name: "vic", role: "operator" });
    fireEvent.click(dialog().getByRole("button", { name: "Close" }));
    expect(screen.queryByLabelText("Link")).toBeNull();
    expect(JSON.stringify({ ...localStorage })).not.toContain("c0de");
  });

  it("changes a role, makes a reset link, shuts out and removes", async () => {
    server["PATCH people/3"] = {};
    server["POST people/3/link"] = { code: "r3set" };
    server["POST people/3/shut-out"] = {};
    server["DELETE people/3"] = {};
    await signedIn("admin", "#/people");
    await screen.findByRole("listitem", { name: "cat" });
    const go = async (open: string, yes: string, what: string) => {
      click(open);
      fireEvent.click(dialog().getByRole("button", { name: yes }));
      await waitFor(() => expect(sent(what)).toHaveLength(1));
    };
    await go("Change the role of cat", "Change", "PATCH people/3");
    await go("Reset link for cat", "Make the link", "POST people/3/link");
    expect(await screen.findByText(/for 30 minutes, and is shown only now/)).toBeTruthy();
    fireEvent.click(dialog().getByRole("button", { name: "Close" }));
    await go("Shut out cat", "Shut out", "POST people/3/shut-out");
    await go("Remove cat", "Remove", "DELETE people/3");
  });
});

describe("my account", () => {
  const KEY = {
    id: 9,
    person: 1,
    person_name: "ann",
    name: "ci",
    role: "viewer",
    made: 1,
    ends: 2,
    used: null,
  };

  it("changes the password and offers to end the keys that stay", async () => {
    server["POST me/password"] = { keys: [KEY] };
    server["GET keys"] = [KEY];
    server["DELETE keys/9"] = {};
    await signedIn("operator", "#/account");
    type("Password of now", "the old password");
    type("New password", "a new long password");
    type("New password, once more", "a new long password");
    click("Change the password");
    await screen.findByText(/Your key still works: ci/);
    expect(sent("POST me/password")[0]?.body).toEqual({
      old: "the old password",
      new: "a new long password",
    });
    click("End the key ci of ann");
    fireEvent.click(dialog().getByRole("button", { name: "End it" }));
    await waitFor(() => expect(sent("DELETE keys/9")).toHaveLength(1));
  });

  it("makes a key that is shown once, and lets a viewer make none", async () => {
    server["POST keys"] = { id: 9, key: "orc_secret", ends: 1802592000 };
    await signedIn("operator", "#/account");
    click("Make a key…");
    type("Name", "ci", dialog());
    type("Role", "operator", dialog());
    type("Works for (days)", "30", dialog());
    fireEvent.click(dialog().getByRole("button", { name: "Make it" }));
    expect(((await screen.findByLabelText("Key")) as HTMLInputElement).value).toBe("orc_secret");
    expect(sent("POST keys")[0]?.body).toEqual({ name: "ci", role: "operator", days: 30 });
    cleanup();
    await signedIn("viewer", "#/account");
    await screen.findByText("A viewer cannot make keys.");
    none("Make a key…");
  });

  it("signs out elsewhere, and tells of a link made in the terminal", async () => {
    server["DELETE me/sessions"] = {};
    await signedIn("viewer", "#/account", {
      terminal_link_until: 1800000000,
      sessions: [
        { id: 1, made: 1, seen: 1, current: true },
        { id: 2, made: 1, seen: 1, current: false },
      ],
    });
    expect(screen.getByText("A link made in a terminal for you still works")).toBeTruthy();
    click("Sign out everywhere else");
    fireEvent.click(dialog().getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(sent("DELETE me/sessions")).toHaveLength(1));
  });

  it("takes the authenticator app away", async () => {
    server["DELETE me/authenticator"] = {};
    await signedIn("viewer", "#/account", { authenticator: true });
    click("Take it away…");
    fireEvent.click(dialog().getByRole("button", { name: "Take it away" }));
    await waitFor(() => expect(sent("DELETE me/authenticator")).toHaveLength(1));
  });
});

describe("settings", () => {
  it("says first how many an authenticator requirement stops", async () => {
    server["PATCH settings"] = { stopped: { people: 2, keys: 1 } };
    await signedIn("owner", "#/settings", { authenticator: true });
    await screen.findByText(/Requiring one stops 2 people and 1 key/);
    click("Require it…");
    expect(sent("PATCH settings")).toEqual([]);
    expect(dialog().getByText(/This stops 2 people and 1 key at once/)).toBeTruthy();
    fireEvent.click(dialog().getByRole("button", { name: "Require it" }));
    await waitFor(() =>
      expect(sent("PATCH settings")[0]?.body).toEqual({ authenticator_required: true }),
    );
  });

  it("can only be read by an admin, and not be required by an owner without an app", async () => {
    await signedIn("admin", "#/settings");
    await screen.findByText("Only an owner can change this.");
    none("Require it…");
    cleanup();
    await signedIn("owner", "#/settings");
    await screen.findByText(/requiring one would stop you too/);
    expect(button("Require it…").disabled).toBe(true);
  });
});

describe("problems and activity", () => {
  const watch = (more: object) => ({
    number: 3,
    name: "shop",
    environment: "dev",
    watch: "on",
    looked: 100,
    waiting: 0,
    problems: [],
    ...more,
  });

  it("marks the menu, and says since when and what waits", async () => {
    server["GET problems"] = [
      watch({ waiting: 2, problems: [{ label: "jobs", since: 100, detail: "not running" }] }),
    ];
    await signedIn("viewer", "#/problems");
    await screen.findByText("not running");
    expect(screen.getByRole("link", { name: /Problems.*1.*problem/ })).toBeTruthy();
    expect(screen.getByText(/2 messages wait/)).toBeTruthy();
    expect(screen.getByText("Fix this")).toBeTruthy();
  });

  it.each([
    [{ watch: "off" }, "Not known"],
    [{ watch: "unset", looked: null }, "Not watched"],
    [{ watch: "behind" }, "Old"],
    [{ watch: "paused" }, "Not known"],
    [{ looked: null }, "Not known"],
    [{}, "No problem"],
  ])("never shows the unknown as well: %o", async (more, word) => {
    server["GET problems"] = [watch(more)];
    await signedIn("viewer", "#/problems");
    await screen.findByText(word);
    if (word !== "No problem") expect(screen.queryByText("No problem")).toBeNull();
  });

  const job = {
    source: "job",
    at: 100,
    by: { kind: "person", id: 1, name: "ann" },
    stack: 3,
    name: "shop",
    environment: "dev",
    job: 7,
    title: "Start everything",
    finished: 101,
    running: false,
    problem: null,
  };

  it("tells who did what on which stack, opens the change, and loads more", async () => {
    server["GET activity"] = {
      entries: [
        job,
        {
          source: "panel",
          at: 99,
          by: null,
          what: "wrong_try",
          about: "a name nobody has",
          person: "",
        },
      ],
      next: "99.0.0.1",
      unread: [],
    };
    await signedIn("operator", "#/activity");
    await screen.findByText("Somebody unknown gave a wrong password or code for a name nobody has");
    expect(screen.getByRole("link", { name: /^Open Start everything/ }).getAttribute("href")).toBe(
      "#/stacks/3/change/7",
    );
    server["GET activity"] = {
      entries: [
        {
          source: "version",
          at: 50,
          by: { kind: "key", id: 1, name: "ci", person_id: 1, person: "ann" },
          stack: 3,
          name: "shop",
          environment: "dev",
          change: "update",
          from: "1.0",
          to: "1.1",
          finished: 60,
          ending: "failed",
          message: "it broke",
          job: null,
        },
      ],
      next: null,
      unread: [],
    };
    click("Show older");
    await screen.findByText("Update from 1.0 to 1.1");
    expect(screen.getByText(/The key “ci” of ann/)).toBeTruthy();
    expect(screen.getByText("it broke")).toBeTruthy();
    expect(screen.getByText("Start everything")).toBeTruthy();
    none("Show older");
  });

  it("puts equal entries together, and filters what is loaded", async () => {
    const wrongTry = {
      source: "panel",
      by: null,
      what: "wrong_try",
      about: "a name nobody has",
      person: "",
    };
    server["GET activity"] = {
      entries: [{ ...wrongTry, at: 99 }, { ...wrongTry, at: 98 }, job],
      next: null,
      unread: [],
    };
    await signedIn("viewer", "#/activity");
    await screen.findByText(/^2 times, last at/);
    expect(screen.getAllByText(/gave a wrong password/)).toHaveLength(1);
    click("Changes of stacks");
    expect(screen.queryByText(/gave a wrong password/)).toBeNull();
    expect(screen.getByText("Start everything")).toBeTruthy();
    expect(screen.getByText(/Only what is loaded here is filtered/)).toBeTruthy();
    click("People and sign-ins");
    expect(screen.queryByText("Start everything")).toBeNull();
    expect(button("People and sign-ins").getAttribute("aria-pressed")).toBe("true");
  });

  it("opens no output for a viewer", async () => {
    server["GET activity"] = { entries: [job], next: null, unread: [] };
    await signedIn("viewer", "#/activity");
    await screen.findByText("Start everything");
    expect(screen.queryByRole("link", { name: /^Open/ })).toBeNull();
  });

  it("opens a change at its address", async () => {
    server["GET stacks/3/job"] = {
      id: 7,
      title: "Start everything",
      started: 100,
      finished: 101,
      running: false,
      question: null,
      lines: ["done it"],
      next: 1,
      problem: null,
    };
    await signedIn("operator", "#/stacks/3/change/7");
    await screen.findByRole("dialog", { name: "Start everything" });
    await screen.findByText("done it");
  });
});

it("reads where it is from the address", () => {
  expect(routeOf("")).toEqual({ screen: "stacks" });
  expect(routeOf("#/stacks/3/change/7")).toEqual({ screen: "stack", number: 3, change: 7 });
  expect(routeOf("#/stacks/x")).toEqual({ screen: "stacks" });
  expect(routeOf("#/account")).toEqual({ screen: "account" });
});

describe("the list and the page of a stack", () => {
  const HIDDEN = "an operator can read why";
  const service = (name: string, state: string, outcome: string) => ({
    ...REPORT.services[0],
    service: name,
    container: `shop-${name}-1`,
    state,
    outcome,
  });

  it("names what stopped, and lists what needs fixing first", async () => {
    server["GET stacks"] = [STACK, { ...STACK, number: 4, name: "zoo" }];
    server["GET stacks/4/status"] = {
      ...REPORT,
      name: "zoo",
      outcome: "fail",
      services: [
        service("app", "running", "ok"),
        service("db", "exited", "fail"),
        service("migrate", "exited", "ok"),
      ],
    };
    await signedIn("viewer");
    await screen.findByText("db has stopped");
    expect(screen.getByText("1.4.0 · 1 of 2 services run")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByRole("listitem").map((one) => one.getAttribute("aria-label"))).toEqual([
        "zoo dev",
        "shop dev",
      ]),
    );
  });

  it("tells a viewer once a card why something is kept from them, and never on what is good", async () => {
    server["GET stacks/3/status"] = {
      ...REPORT,
      outcome: "fail",
      findings: [
        { label: "disk", outcome: "ok", detail: HIDDEN },
        { label: "application", outcome: "fail", detail: HIDDEN },
        { label: "certificate", outcome: "warn", detail: HIDDEN },
      ],
    };
    await signedIn("viewer", "#/stacks/3");
    await screen.findByText("disk");
    expect(screen.getAllByText(HIDDEN)).toHaveLength(1);
  });

  it("shows an update of the page once, with who did it, and the reason only above", async () => {
    const by = { kind: "person", id: 2, name: "olga" };
    server["GET stacks/3/history"] = {
      attempts: [
        {
          kind: "update",
          from: "1.0",
          to: "1.1",
          started: 101,
          before: null,
          finished: 110,
          ending: "failed",
          message: "1.1 did not start",
          by,
        },
      ],
    };
    server["GET stacks/3/jobs"] = [
      {
        id: 7,
        title: "Update to 1.1",
        started: 100,
        finished: 111,
        running: false,
        problem: "1.1 did not start",
        by,
      },
    ];
    await signedIn("operator", "#/stacks/3");
    await screen.findByText("Update from 1.0 to 1.1");
    expect(screen.queryByText("Update to 1.1")).toBeNull();
    expect(screen.getByText(/^olga · /)).toBeTruthy();
    expect(screen.getAllByText(/1\.1 did not start/)).toHaveLength(1);
    expect(button("Go back to 1.0…")).toBeTruthy();
    expect(button(/^Output of Update from 1.0 to 1.1/)).toBeTruthy();
  });
});

describe("a panel under load", () => {
  it("waits out too many at once about a stack without a word, and says it when it stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server["GET stacks/3/status"] = refused(429, "this stack answers slowly", {
      "Retry-After": "5",
    });
    await signedIn("operator", "#/stacks/3");
    // On a slow machine the first question may not have left yet, so the clock is moved until each sign is there.
    const until = async (there: () => boolean) => {
      while (!there()) await act(() => vi.advanceTimersByTimeAsync(500));
    };
    await until(() => sent("GET stacks/3/status").length > 1);
    expect(screen.queryByText(/answers slowly/)).toBeNull();
    await until(() => screen.queryByText("this stack answers slowly") !== null);
  });

  it("tries a sign-in again when it was dropped without an answer", async () => {
    let tries = 0;
    server["POST session"] = () => {
      tries += 1;
      if (tries < 2) throw new TypeError("Failed to fetch");
      return { token: "s1", device: "d1" };
    };
    server["GET me"] = me("viewer");
    render(<Root />);
    await screen.findByRole("button", { name: "Sign in" });
    type("Name", "ann");
    type("Password", "a long password");
    click("Sign in");
    await screen.findByRole("navigation", { name: "Menu" }, { timeout: 4000 });
  });

  it("asks nothing about a stack that was just taken off", async () => {
    server["DELETE stacks/3"] = {};
    await signedIn("admin", "#/stacks/3");
    await screen.findByText("shop-app-1");
    // The list is read again slowly: the old one still names the stack.
    server["GET stacks"] = () => new Promise(() => {});
    click("Take off the list…");
    fireEvent.click(dialog().getByRole("button", { name: "Take it off" }));
    await screen.findByRole("heading", { name: "Stacks" });
    const before = asked.filter((one) => one.what.includes("stacks/3")).length;
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(asked.filter((one) => one.what.includes("stacks/3")).length).toBe(before);
    expect(screen.queryByRole("link", { name: "shop dev" })).toBeNull();
  });
});

describe("answers that come in parts", () => {
  const by = { kind: "person", id: 2, name: "olga" };
  const attempt = (number: number) => ({
    kind: "update",
    from: `1.${number - 1}`,
    to: `1.${number}`,
    started: number * 100,
    before: null,
    finished: number * 100 + 5,
    ending: "succeeded",
    message: "",
    by,
  });
  const order = (number: number) => ({
    id: number,
    title: `Update to 1.${number}`,
    started: number * 100 - 1,
    finished: number * 100 + 6,
    running: false,
    problem: null,
    by,
  });

  it("loads older changes when asked, each once and joined with its order", async () => {
    server["GET stacks/3/history"] = { attempts: [attempt(3), attempt(4)], next: 2 };
    server["GET stacks/3/jobs"] = [order(4), order(3), order(2)];
    await signedIn("operator", "#/stacks/3");
    await screen.findByText("Update from 1.3 to 1.4");
    // The order of a change that is not read yet waits for it.
    expect(screen.queryByText("Update to 1.2")).toBeNull();
    server["GET stacks/3/history"] = { attempts: [attempt(1), attempt(2)], next: null };
    click("Show older changes");
    await screen.findByText("Update from 1.1 to 1.2");
    expect(screen.queryByText("Update to 1.2")).toBeNull();
    expect(screen.getAllByText(/^Update from/)).toHaveLength(4);
    expect(button(/^Output of Update from 1.1 to 1.2/)).toBeTruthy();
    none("Show older changes");
    // A new change pushes one out of the newest ones: it stays shown.
    server["GET stacks/3/history"] = { attempts: [attempt(4), attempt(5)], next: 3 };
    click("Look again");
    await screen.findByText("Update from 1.4 to 1.5");
    expect(screen.getAllByText(/^Update from/)).toHaveLength(5);
  });

  it("says how many lines of an output are not shown, and where all of it is", async () => {
    server["GET stacks/3/job"] = {
      id: 7,
      title: "Update to 2.0",
      started: 100,
      finished: 101,
      running: false,
      question: null,
      lines: ["the last line"],
      next: 1201,
      left_out: 1200,
      problem: null,
    };
    await signedIn("operator", "#/stacks/3/change/7");
    await screen.findByText("the last line");
    expect(screen.getByText(/The first 1,200 lines are not shown here/)).toBeTruthy();
    expect(screen.getByText(".orcargo/dev/jobs/7.jsonl")).toBeTruthy();
  });
});

const address = (name: string, more: object = {}) => ({
  name,
  url: `http://${name}`,
  stack: { number: 3, name: "shop", environment: "dev" },
  service: "app",
  port: 8080,
  from: "added",
  id: 7,
  state: "works",
  ...more,
});
const names = (addresses: object[], gateway: object = { state: "running", port: 80 }) => ({
  format: 1,
  gateway,
  addresses,
  notes: [],
});
const row = (name: string) =>
  within(screen.getByRole("listitem", { name: new RegExp(`^${name},`) }));

describe("addresses", () => {
  const ALL = [
    address("a.localhost"),
    address("b.localhost", { state: "stopped", from: "settings_file", id: undefined }),
    address("c.localhost", {
      state: "name_taken",
      from: "settings_file",
      id: undefined,
      taken_by: { number: 4, name: "blog", environment: "dev" },
    }),
    address("d.localhost", { state: "name_free", from: "settings_file", id: undefined }),
    address("e.localhost", { state: "no_service" }),
    address("f.localhost", { state: "not_answering" }),
    address("g.localhost", { state: "not_reachable", detail: "an operator can read why" }),
    address("h.localhost", { state: "waiting" }),
    address("i.localhost", { state: "refused" }),
    address("j.localhost", { state: "too_many" }),
    address("k.localhost", { state: "gateway_down" }),
    address("l.localhost", { state: "unknown" }),
    address("m.localhost", {
      state: "moved_to_the_moon",
      detail: "nothing is known of it",
    }),
  ];

  it("show a viewer every state in words, and nothing that changes something", async () => {
    server["GET addresses"] = names(ALL);
    await signedIn("viewer", "#/addresses");
    await screen.findByText("Works");
    for (const [name, word] of [
      ["a", "Works"],
      ["b", "Stack stopped"],
      ["c", "Name taken"],
      ["d", "Name free"],
      ["e", "No such service"],
      ["f", "App does not answer"],
      ["g", "Out of reach"],
      ["h", "Waits"],
      ["i", "Refused"],
      ["j", "Too many names"],
      ["k", "Gateway not running"],
      ["l", "Not known"],
      ["m", "Moved to the moon"],
    ] as const) {
      expect(row(`${name}.localhost`).getByText(word)).toBeTruthy();
    }
    expect(row("c.localhost").getByText(/blog dev has this name/)).toBeTruthy();
    expect(row("b.localhost").getByText(/change it there/)).toBeTruthy();
    // What another stack has, or nobody, is not a link.
    expect(row("c.localhost").queryByRole("link", { name: /c\.localhost/ })).toBeNull();
    expect(
      row("a.localhost")
        .getByRole("link", { name: /a\.localhost/ })
        .getAttribute("href"),
    ).toBe("http://a.localhost");
    // A state the page does not know is shown with its text, never as good.
    const later = row("m.localhost");
    expect(later.getByText("nothing is known of it")).toBeTruthy();
    expect(later.getByText("Moved to the moon").getAttribute("data-tone")).toBe("warn");
    for (const name of [/Add an address/, /^Remove/, /^Give/, /^Look at/]) none(name);
  });

  it("say how to install the gateway when there is none", async () => {
    server["GET addresses"] = names([], { state: "not_installed", port: 0 });
    await signedIn("admin", "#/addresses");
    await screen.findByText("Not installed");
    expect((screen.getByLabelText(/Run this in a terminal/) as HTMLInputElement).value).toBe(
      "orcargo gateway install",
    );
    expect(screen.getByText("No address yet")).toBeTruthy();
  });

  it("say what a detail says, and not that nothing answers", async () => {
    const detail = "it only sends visitors on to https://f.localhost/";
    server["GET addresses"] = names([address("f.localhost", { state: "not_answering", detail })]);
    await signedIn("admin", "#/addresses");
    await screen.findByText(detail);
    expect(screen.queryByText(/Nothing answers on port/)).toBeNull();
  });

  it("let an operator look again, and no more", async () => {
    server["GET addresses"] = names([
      address("a.localhost"),
      address("f.localhost", { state: "not_answering", id: 9 }),
    ]);
    server["POST addresses/9/look"] = names([]);
    await signedIn("operator", "#/addresses");
    fireEvent.click(await screen.findByRole("button", { name: "Look at f.localhost again" }));
    await waitFor(() => expect(sent("POST addresses/9/look")).toHaveLength(1));
    for (const name of [/Add an address/, /^Remove/, /^Look at a/]) none(name);
  });

  it("let an admin add one, choosing from what is there and checking the name", async () => {
    server["GET addresses"] = names([
      address("taken.localhost", { stack: { number: 4, name: "blog", environment: "dev" } }),
    ]);
    server["GET stacks/3/services"] = [
      { name: "net", ports: [], on_host: true },
      { name: "app", ports: [8080, 9000], on_host: false },
      { name: "api", ports: [], on_host: false },
    ];
    server["POST addresses"] = { id: 1, next: "It is given to the gateway." };
    await signedIn("admin", "#/addresses");
    await screen.findByText("Works");
    click("Add an address…");
    const form = dialog();
    const value = (label: string | RegExp) =>
      (form.getByLabelText(label) as HTMLInputElement).value;
    await waitFor(() => expect(value("Service")).toBe("app"));
    expect(value("Port inside the container")).toBe("8080");
    type("Service", "api", form);
    expect(value("Port inside the container")).toBe("");
    type("Service", "app", form);
    const name = form.getByLabelText("Name") as HTMLInputElement;
    for (const [written, said] of [
      ["shop", /A name has a dot/],
      ["shop.example.com", /for this machine only, so the name has to end in \.localhost/],
      ["a_b.localhost", /Between dots/],
      ["Taken.LocalHost.", /blog dev has this name already/],
    ] as const) {
      type("Name", written, form);
      expect(form.getByText(said)).toBeTruthy();
      expect(name.validity.valid).toBe(false);
    }
    type("Name", "Shop.localhost", form);
    expect(name.validity.valid).toBe(true);
    fireEvent.submit(name.closest("form") as HTMLFormElement);
    await screen.findByText("It is given to the gateway.");
    expect(sent("POST addresses")[0]?.body).toEqual({
      stack: 3,
      name: "shop.localhost",
      service: "app",
      port: 8080,
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("remove one after asking, and ask for the password when the server does", async () => {
    server["GET addresses"] = names([address("a.localhost")]);
    let confirmed = false;
    server["DELETE addresses/7"] = () =>
      confirmed
        ? { next: "The name stops answering." }
        : new Response('{"needs":"confirm"}', { status: 403 });
    server["POST me/confirm"] = () => {
      confirmed = true;
      return {};
    };
    await signedIn("admin", "#/addresses");
    fireEvent.click(await screen.findByRole("button", { name: /^Remove a\.localhost/ }));
    expect(sent("DELETE addresses/7")).toHaveLength(0);
    expect(dialog().getByText(/Nothing of the stack is touched/)).toBeTruthy();
    click("Remove");
    await screen.findByText("Give your password again");
    type("Password", "a long password", dialog());
    click("Go on");
    await screen.findByText("The name stops answering.");
    expect(sent("DELETE addresses/7")).toHaveLength(2);
    // The button that was pressed is gone, so the keyboard goes on from a control that shows it.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add an address…" })),
    );
  });

  it("give a free name to the stack that waits for it", async () => {
    server["GET addresses"] = names([
      address("d.localhost", { state: "name_free", id: undefined }),
    ]);
    server["POST addresses/give"] = { next: "It leads there soon." };
    await signedIn("admin", "#/addresses");
    fireEvent.click(await screen.findByRole("button", { name: "Give d.localhost to shop dev" }));
    click("Give it");
    await screen.findByText("It leads there soon.");
    expect(sent("POST addresses/give")[0]?.body).toEqual({ stack: 3, name: "d.localhost" });
  });

  it("are links on the list of stacks and on the page of a stack", async () => {
    server["GET addresses"] = names([
      address("shop.localhost"),
      address("api.localhost", { state: "stopped" }),
      address("blog.localhost", { state: "name_taken" }),
    ]);
    await signedIn("viewer");
    const link = await screen.findByRole("link", { name: /shop\.localhost/ });
    expect(link.getAttribute("href")).toBe("http://shop.localhost");
    expect(screen.getByText("and 1 more")).toBeTruthy();
    cleanup();
    await signedIn("viewer", "#/stacks/3");
    const list = await screen.findByRole("list", { name: "Addresses" });
    expect(within(list).getAllByRole("link")).toHaveLength(2);
    expect(within(list).getByText("(stack stopped)")).toBeTruthy();
    expect(within(list).queryByText(/blog\.localhost/)).toBeNull();
  });

  it("are not shown as current once they cannot be read", async () => {
    server["GET addresses"] = names([address("shop.localhost")]);
    await signedIn("viewer");
    await screen.findByRole("link", { name: /shop\.localhost/ });
    server["GET addresses"] = () => new Response("no", { status: 502 });
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(screen.queryByRole("link", { name: /shop\.localhost/ })).toBeNull());
  });

  const PUBLIC = { state: "running", port: 80, public: true, https_port: 443 };
  const RECORDS = [
    { type: "A", name: "d.example.com", value: "203.0.113.7" },
    { type: "AAAA", name: "d.example.com", value: "2001:db8::7" },
  ];
  const secure = (name: string, more: object = {}) =>
    address(name, { url: `https://${name}`, ...more });
  const PUBLIC_ALL = [
    secure("a.example.com", { certificate: "89 days left" }),
    address("b.localhost", { state: "not_served" }),
    secure("d.example.com", { state: "waits_for_dns", record: RECORDS }),
    secure("e.example.com", {
      state: "dns_unknown",
      record: [{ type: "A", name: "e.example.com" }],
    }),
    secure("f.example.com", { state: "waits_for_certificate" }),
    secure("g.example.com", { state: "certificate_failed", detail: "an operator can read why" }),
  ];

  it("say how each public name stands, what to do, and which records to make", async () => {
    server["GET addresses"] = names(PUBLIC_ALL, PUBLIC);
    await signedIn("viewer", "#/addresses");
    await screen.findByText("Works");
    expect(screen.getByText(/public: it serves the names on ports 80 and 443/)).toBeTruthy();
    for (const [name, word, todo] of [
      ["b.localhost", "Not served", /A public gateway serves no \.localhost names/],
      ["d.example.com", "Waits for DNS", /Make the record below/],
      ["e.example.com", "DNS not known", /could not be told/],
      ["f.example.com", "Waits for certificate", /only 10 new names/],
      ["g.example.com", "Certificate failed", /ports 80 and 443 are open/],
    ] as const) {
      expect(row(name).getByText(word)).toBeTruthy();
      expect(row(name).getByText(todo)).toBeTruthy();
    }
    expect(row("a.example.com").getByText("Certificate: 89 days left")).toBeTruthy();
    // Each field of the DNS provider's form has its value alone, to copy.
    const fields = (name: string, label: string) =>
      (row(name).queryAllByLabelText(label) as HTMLTextAreaElement[]).map((one) => one.value);
    expect(fields("d.example.com", "Name")).toEqual(["d.example.com", "d.example.com"]);
    expect(fields("d.example.com", "Value")).toEqual(["203.0.113.7", "2001:db8::7"]);
    expect(row("d.example.com").getByText("Record to make: type AAAA")).toBeTruthy();
    // Without an address of its own to give, there is nothing to copy, and the page says which is meant.
    expect(fields("e.example.com", "Value")).toEqual([]);
    expect(row("e.example.com").getByText(/the public address of this machine/)).toBeTruthy();
    expect(row("g.example.com").getByText("an operator can read why")).toBeTruthy();
    // What only a terminal can do is offered to who may add names.
    expect(screen.queryByLabelText("If it does lead here, run")).toBeNull();
  });

  it("show an admin the command that says a name leads here", async () => {
    server["GET addresses"] = names(PUBLIC_ALL, PUBLIC);
    await signedIn("admin", "#/addresses");
    await screen.findByText("DNS not known");
    const command = row("e.example.com").getByLabelText("If it does lead here, run");
    expect((command as HTMLTextAreaElement).value).toBe(
      "orcargo gateway add 3 e.example.com --service app --port 8080 --leads-here",
    );
  });

  it("say when DNS was asked too lately to be asked again", async () => {
    const waiting = secure("d.example.com", { state: "waits_for_dns", record: RECORDS, id: 9 });
    server["GET addresses"] = names([waiting], PUBLIC);
    server["POST addresses/9/look"] = { ...names([waiting], PUBLIC), dns_again_in_seconds: 42 };
    await signedIn("operator", "#/addresses");
    fireEvent.click(await screen.findByRole("button", { name: "Look at d.example.com again" }));
    await screen.findByText(/not asked again for 42 s/);
  });

  it("install a public gateway again as a public one", async () => {
    server["GET addresses"] = names([], { ...PUBLIC, state: "missing" });
    await signedIn("admin", "#/addresses");
    await screen.findByText("Gone");
    expect((screen.getByLabelText(/Run this in a terminal/) as HTMLInputElement).value).toBe(
      "orcargo gateway install --public",
    );
  });

  it.each([
    [
      "a public gateway",
      PUBLIC,
      "shop.localhost",
      /serves no \.localhost names/,
      "shop.example.com",
    ],
    [
      "no gateway",
      { state: "not_installed", port: 0 },
      "shop",
      /A name has a dot/,
      "shop.example.com",
    ],
  ])(
    "check a new name against %s, and warn of a public one",
    async (_, gateway, bad, said, good) => {
      server["GET addresses"] = names([], gateway);
      server["GET stacks/3/services"] = [{ name: "app", ports: [8080], on_host: false }];
      await signedIn("admin", "#/addresses");
      await screen.findByText("No address yet");
      click("Add an address…");
      const form = dialog();
      const name = form.getByLabelText("Name") as HTMLInputElement;
      type("Name", bad, form);
      expect(form.getByText(said)).toBeTruthy();
      expect(name.validity.valid).toBe(false);
      expect(form.queryByText("This is a public name")).toBeNull();
      type("Name", good, form);
      expect(name.validity.valid).toBe(true);
      expect(form.getByText("This is a public name")).toBeTruthy();
      expect(form.getByText(/public logs of certificates/)).toBeTruthy();
    },
  );

  it("say how long ago the list was looked at, and that a change is not in it yet", async () => {
    server["GET addresses"] = {
      ...names([address("a.localhost")]),
      seen_seconds_ago: 40,
      before_a_change: true,
    };
    await signedIn("viewer", "#/addresses");
    await screen.findByText(/Seen 40 s ago/);
    expect(screen.getByText(/from before the last change/)).toBeTruthy();
  });
});
