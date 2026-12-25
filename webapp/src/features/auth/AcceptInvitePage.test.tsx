import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadShellSetup } from "@/crud/loadResources";
import { resetPeople, setPeople } from "@/people/config";
import { buildRouter } from "@/router";
import { fakePeople, PREVIEW, refusal } from "@/test/people";

/**
 * The page an invited person lands on, on a fake team API. The session is a mutable stand-in so each case says
 * who is signed in (nobody, the invited account, someone else).
 */
const TOKEN = "Zk3nQ8vLp0TrXa91mBcDe7FgHiJk2NoP";

const session = vi.hoisted(() => ({
  status: "unauthenticated" as "loading" | "authenticated" | "unauthenticated",
  user: null as null | { id: string; name: string; email: string },
  adopt: vi.fn(async (_token?: string) => {}),
  logout: vi.fn(async () => {}),
  /** A change of session, told to every page that reads it, as the real provider does. */
  version: 0,
  listeners: new Set<() => void>(),
  change(patch: {
    status?: "loading" | "authenticated" | "unauthenticated";
    user?: null | { id: string; name: string; email: string };
  }) {
    Object.assign(session, patch);
    session.version += 1;
    for (const listener of session.listeners) listener();
  },
}));
vi.mock("@/auth/AuthProvider", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    AuthProvider: ({ children }: { children: React.ReactNode }) => children,
    useAuth: () => {
      useSyncExternalStore(
        (listener) => {
          session.listeners.add(listener);
          return () => session.listeners.delete(listener);
        },
        () => session.version,
      );
      return {
        status: session.status,
        user: session.user,
        adopt: session.adopt,
        logout: session.logout,
        login: vi.fn(),
        can: () => false,
        runs: () => true,
        isAuthenticated: () => session.status === "authenticated",
      };
    },
  };
});

let navigated: unknown[] = [];

/** Did the match chain end in a not-found? */
const isNotFound = (router: ReturnType<typeof buildRouter>) =>
  router.state.matches.some((m) => m._notFound || m.status === "notFound");

async function open(
  adapterState: Parameters<typeof fakePeople>[0] = {},
  query = `?token=${TOKEN}`,
) {
  // The route loads the product's shell setup, which may register its own team API: run it first, so the
  // fake set below is the one the page reads.
  await loadShellSetup();
  const fake = fakePeople(adapterState);
  setPeople({
    adapter: fake.adapter,
    roles: [{ key: "staff", label: { en: "Store staff", id: "Staf toko" } }],
  });
  window.history.replaceState(null, "", `/accept-invite${query}`);
  const ctx = {
    auth: { isAuthenticated: () => session.status === "authenticated", can: () => false },
  };
  const router = buildRouter(ctx);
  router.update({ context: ctx, history: createBrowserHistory() });
  await router.load();
  vi.spyOn(router, "navigate").mockImplementation((async (opts: unknown) => {
    navigated.push(opts);
  }) as never);
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={new QueryClient()}>
        <ModalsProvider>
          <RouterProvider router={router} />
        </ModalsProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  return { ...fake, router };
}

beforeEach(() => {
  session.status = "unauthenticated";
  session.user = null;
  session.adopt.mockReset();
  session.adopt.mockImplementation(async () => {});
  session.logout.mockClear();
  navigated = [];
});
afterEach(() => {
  cleanup();
  resetPeople();
  vi.restoreAllMocks();
  for (const m of document.head.querySelectorAll('meta[name="referrer"]')) m.remove();
});

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("reading the link", () => {
  it("shows the store, the role, the inviter and the fixed address, and reads the link once the session is known", async () => {
    const { adapter } = await open();
    expect(await screen.findByRole("heading", { name: "Join Toko Maju" })).toBeTruthy();
    expect(screen.getByText("Alex Morgan invited you to join as Store staff.")).toBeTruthy();
    const email = screen.getByLabelText("Invited address") as HTMLInputElement;
    expect(email.value).toBe("sam@example.test");
    expect(email.readOnly).toBe(true);
    expect(adapter.preview).toHaveBeenCalledTimes(1);
    expect(adapter.preview.mock.calls[0][1]).toBe(TOKEN);
  });

  it("waits for the session before reading the link, since a signed-in caller is told whether it is theirs", async () => {
    session.status = "loading";
    const { adapter } = await open();
    await screen.findByText("Checking your invitation");
    expect(adapter.preview).not.toHaveBeenCalled();
  });

  it("takes the token out of the address bar and the history entry, and asks for no Referer while open", async () => {
    await open();
    await screen.findByRole("heading", { name: "Join Toko Maju" });
    expect(window.location.search).toBe("");
    expect(window.location.href).not.toContain(TOKEN);
    expect(document.querySelector('meta[name="referrer"]')?.getAttribute("content")).toBe(
      "no-referrer",
    );
    // The token is not drawn anywhere on the page either.
    expect(document.body.innerHTML).not.toContain(TOKEN);
    cleanup();
    expect(document.querySelector('meta[name="referrer"]')).toBeNull();
  });

  it("explains a page opened without its link instead of asking for nothing", async () => {
    const { adapter } = await open({}, "");
    expect(
      await screen.findByText("Open the link from your invitation email to continue."),
    ).toBeTruthy();
    expect(adapter.preview).not.toHaveBeenCalled();
  });
});

describe("a person with no account", () => {
  it("creates the account with a name and a password, then starts the session and goes in", async () => {
    const { adapter } = await open();
    await screen.findByText("Create your account to join.");
    type("Your name", "Sam Wijaya");
    type("Choose a password", "rahasia-12345");
    type("Repeat the password", "rahasia-12345");
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
    await waitFor(() =>
      expect(adapter.accept).toHaveBeenCalledWith(expect.anything(), TOKEN, {
        name: "Sam Wijaya",
        password: "rahasia-12345",
        passwordConfirmation: "rahasia-12345",
      }),
    );
    await waitFor(() => expect(session.adopt).toHaveBeenCalledWith("session-token"));
    await waitFor(() => expect(navigated).toEqual([{ to: "/", replace: true }]));
  });

  it("does not read the spent link again while the session starts, so no 'already used' flashes before the first screen", async () => {
    const { adapter } = await open();
    // Beginning the session changes the session, as the real provider does.
    session.adopt.mockImplementation(async () => {
      session.change({
        status: "authenticated",
        user: { id: "u-9", name: "Sam", email: "sam@example.test" },
      });
    });
    await screen.findByText("Create your account to join.");
    type("Your name", "Sam Wijaya");
    type("Choose a password", "rahasia-12345");
    type("Repeat the password", "rahasia-12345");
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
    await waitFor(() => expect(navigated).toEqual([{ to: "/", replace: true }]));
    expect(adapter.preview).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "This invitation was already used" })).toBeNull();
  });

  it("holds the form back on a short password, a missing name and passwords that differ", async () => {
    const { adapter } = await open();
    await screen.findByText("Create your account to join.");
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
    expect(await screen.findByText("Name is required")).toBeTruthy();
    expect(screen.getByText("Minimum 8 characters")).toBeTruthy();
    type("Your name", "Sam");
    type("Choose a password", "rahasia-12345");
    type("Repeat the password", "rahasia-1234x");
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
    expect(await screen.findByText("The passwords do not match")).toBeTruthy();
    expect(adapter.accept).not.toHaveBeenCalled();
  });
});

describe("a person who already has an account", () => {
  const existing = { preview: { ...PREVIEW, accountExists: true } };

  it("asks only for that account's password and offers the way to reset it", async () => {
    const { adapter } = await open(existing);
    await screen.findByText(/already has an account/);
    expect(screen.queryByLabelText("Your name")).toBeNull();
    expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe(
      "/forgot-password",
    );
    type("Password", "rahasia-12345");
    fireEvent.click(screen.getByRole("button", { name: "Sign in and join" }));
    await waitFor(() =>
      expect(adapter.accept).toHaveBeenCalledWith(expect.anything(), TOKEN, {
        password: "rahasia-12345",
      }),
    );
    await waitFor(() => expect(session.adopt).toHaveBeenCalledWith("session-token"));
  });

  it("marks the password field on a wrong password and sends nobody anywhere", async () => {
    const { adapter } = await open(existing);
    adapter.accept.mockRejectedValue(refusal(401, "invalid_credentials"));
    await screen.findByText(/already has an account/);
    type("Password", "nope-nope-nope");
    fireEvent.click(screen.getByRole("button", { name: "Sign in and join" }));
    expect(await screen.findByText("That password is not right.")).toBeTruthy();
    expect(session.adopt).not.toHaveBeenCalled();
    expect(navigated).toEqual([]);
  });
});

describe("a signed-in person", () => {
  it("joins with one button when the link is for their own account", async () => {
    session.status = "authenticated";
    session.user = { id: "u-9", name: "Sam", email: "sam@example.test" };
    const { adapter } = await open({
      preview: { ...PREVIEW, accountExists: true, signedInMatches: true },
    });
    // A signed-in acceptance answers with no token: the session already exists.
    adapter.accept.mockResolvedValue({
      user: { id: "u-9", name: "Sam", email: "sam@example.test" },
      store: { id: "s-1", slug: "maju", name: "Toko Maju" },
      created: false,
    });
    await screen.findByText("You are signed in as sam@example.test.");
    expect(screen.queryByLabelText("Password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
    await waitFor(() => expect(adapter.accept).toHaveBeenCalledWith(expect.anything(), TOKEN, {}));
    // No new token: the session already exists, and its grants are read again for the new role.
    await waitFor(() => expect(session.adopt).toHaveBeenCalledWith(undefined));
  });

  it("is told when the link is for another account, and can sign out to carry on", async () => {
    session.status = "authenticated";
    session.user = { id: "u-5", name: "Other", email: "other@example.test" };
    const { adapter } = await open({
      preview: { ...PREVIEW, accountExists: true, signedInMatches: false },
    });
    expect(
      await screen.findByText(
        "You are signed in as other@example.test, but this invitation is for sam@example.test.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept invitation" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out and continue" }));
    await waitFor(() => expect(session.logout).toHaveBeenCalled());
    await waitFor(() => expect(adapter.preview.mock.calls.length).toBeGreaterThan(1));
  });
});

describe("a link that cannot be used", () => {
  const cases: [string, number, string, string][] = [
    ["unknown, withdrawn or replaced", 404, "invitation_not_found", "This link no longer works"],
    ["expired", 422, "invitation_expired", "This invitation has expired"],
    ["already used", 422, "invitation_already_used", "This invitation was already used"],
    [
      "sent by somebody who may no longer invite",
      422,
      "invitation_sender_not_allowed",
      "This invitation is no longer valid",
    ],
    ["without a seat", 402, "limit_reached", "No seat is free"],
    ["answered too often", 429, "rate_limited", "Too many tries"],
  ];

  for (const [name, status, code, title] of cases) {
    it(`says so in its own words when it is ${name}`, async () => {
      const fake = fakePeople();
      fake.adapter.preview.mockRejectedValue(refusal(status, code));
      setPeople({ adapter: fake.adapter });
      window.history.replaceState(null, "", `/accept-invite?token=${TOKEN}`);
      const ctx = { auth: { isAuthenticated: () => false, can: () => false } };
      const router = buildRouter(ctx);
      router.update({ context: ctx, history: createBrowserHistory() });
      await router.load();
      render(
        <MantineProvider env="test">
          <QueryClientProvider client={new QueryClient()}>
            <ModalsProvider>
              <RouterProvider router={router} />
            </ModalsProvider>
          </QueryClientProvider>
        </MantineProvider>,
      );
      expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
      expect(screen.queryByLabelText("Choose a password")).toBeNull();
    });
  }

  it("points a used link to sign-in", async () => {
    const fake = fakePeople();
    fake.adapter.preview.mockRejectedValue(refusal(422, "invitation_already_used"));
    setPeople({ adapter: fake.adapter });
    window.history.replaceState(null, "", `/accept-invite?token=${TOKEN}`);
    const ctx = { auth: { isAuthenticated: () => false, can: () => false } };
    const router = buildRouter(ctx);
    router.update({ context: ctx, history: createBrowserHistory() });
    await router.load();
    render(
      <MantineProvider env="test">
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect((await screen.findByRole("link", { name: "Sign in" })).getAttribute("href")).toBe(
      "/login",
    );
  });

  it("offers to try again when the link could not be read at all, rather than calling it bad", async () => {
    const fake = fakePeople();
    fake.adapter.preview.mockRejectedValueOnce(refusal(500, "server_error", "Boom"));
    setPeople({ adapter: fake.adapter });
    window.history.replaceState(null, "", `/accept-invite?token=${TOKEN}`);
    const ctx = { auth: { isAuthenticated: () => false, can: () => false } };
    const router = buildRouter(ctx);
    router.update({ context: ctx, history: createBrowserHistory() });
    await router.load();
    render(
      <MantineProvider env="test">
        <QueryClientProvider client={new QueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Join Toko Maju" })).toBeTruthy();
  });

  it("moves to the expired state when the link expires between reading it and accepting", async () => {
    const { adapter } = await open();
    adapter.accept.mockRejectedValue(refusal(422, "invitation_expired"));
    await screen.findByText("Create your account to join.");
    type("Your name", "Sam");
    type("Choose a password", "rahasia-12345");
    type("Repeat the password", "rahasia-12345");
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
    expect(
      await screen.findByRole("heading", { name: "This invitation has expired" }),
    ).toBeTruthy();
    expect(session.adopt).not.toHaveBeenCalled();
  });

  it("words a throttled accept above the form and keeps what was typed", async () => {
    const { adapter } = await open();
    adapter.accept.mockRejectedValue(refusal(429, "rate_limited"));
    await screen.findByText("Create your account to join.");
    type("Your name", "Sam");
    type("Choose a password", "rahasia-12345");
    type("Repeat the password", "rahasia-12345");
    fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many tries");
    expect((screen.getByLabelText("Your name") as HTMLInputElement).value).toBe("Sam");
  });
});

describe("the route", () => {
  it("is reachable signed out, and is not found where the backend keeps no team", async () => {
    const ctx = { auth: { isAuthenticated: () => false, can: () => false } };
    window.history.replaceState(null, "", `/accept-invite?token=${TOKEN}`);
    const none = buildRouter(ctx);
    none.update({ context: ctx, history: createBrowserHistory() });
    await none.load();
    expect(isNotFound(none)).toBe(true);

    setPeople({ adapter: fakePeople().adapter });
    const some = buildRouter(ctx);
    some.update({ context: ctx, history: createBrowserHistory() });
    await some.load();
    expect(some.state.location.pathname).toBe("/accept-invite");
    expect(isNotFound(some)).toBe(false);
  });
});
