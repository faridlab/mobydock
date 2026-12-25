import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SignInChallenge } from "@/lib/api/adapters/types";
import { queryClient } from "@/lib/query/queryClient";

/**
 * Signing in to an account with two-factor on: the password leads to a code step, and only a right code signs the
 * person in. A wrong code, too many of them, a recovery code and a step that has ended each have their own way.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { AuthProvider, useAuth } = await import("@/auth/AuthProvider");
const { tokenStore } = await import("@/auth/tokenStore");
const { ApiError } = await import("@/lib/api/client");
const { LoginPage } = await import("./LoginPage");
const { TwoFactorGraceNotice } = await import("./TwoFactorGraceNotice");

const CHALLENGE: SignInChallenge = { kind: "two-factor", challenge: "ch-1" };

const DAY = 86_400_000;
/** A grace end a month ahead, and one a day behind, so the tests do not age with the calendar. */
const inAMonth = () => new Date(Date.now() + 30 * DAY).toISOString();
const yesterday = () => new Date(Date.now() - DAY).toISOString();

/** What the account page does once the person has switched two-factor on. */
function SwitchedOn() {
  const { twoFactorEnrolled } = useAuth();
  return (
    <button type="button" onClick={twoFactorEnrolled}>
      Switched on
    </button>
  );
}

function sessionWith(completeSignIn: SessionAdapter["completeSignIn"]) {
  adapter.session = {
    name: "test",
    refresh: "none",
    login: vi.fn().mockResolvedValue(CHALLENGE),
    completeSignIn,
    profile: async () => ({ id: "u1", name: "Ana", email: "ana@example.test", roles: ["admin"] }),
    logout: vi.fn().mockResolvedValue(undefined),
  };
}

async function show(at = "/login") {
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/login", component: LoginPage }),
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => (
          <>
            <p>Home</p>
            <SwitchedOn />
            <TwoFactorGraceNotice />
          </>
        ),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </MantineProvider>
    </QueryClientProvider>,
  );
}

async function password() {
  fireEvent.change(await screen.findByLabelText("Email"), {
    target: { value: "ana@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret123" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign in" })));
  await screen.findByRole("heading", { level: 1, name: "Enter your code" });
}

async function typeCode(code: string) {
  for (const [i, d] of [...code].entries()) {
    fireEvent.change(screen.getByLabelText(`Digit ${i + 1} of the code`), { target: { value: d } });
  }
}

afterEach(() => {
  cleanup();
  tokenStore.clear();
  adapter.session = {};
});

describe("the sign-in code step", () => {
  it("asks for a code after the password, and signs in only with a right one", async () => {
    const complete = vi.fn().mockResolvedValue("tok-1");
    sessionWith(complete);
    await show();
    await password();
    expect(tokenStore.getAccess()).toBeNull();
    expect(screen.getByLabelText("Digit 1 of the code").getAttribute("autocomplete")).toBe(
      "one-time-code",
    );
    await act(async () => typeCode("123456"));
    await screen.findByText("Home");
    expect(complete).toHaveBeenCalledWith(expect.anything(), CHALLENGE, { code: "123456" }, false);
    expect(tokenStore.getAccess()).toBe("tok-1");
  });

  it("says a wrong code is wrong and stays signed out", async () => {
    sessionWith(vi.fn().mockRejectedValue(new ApiError(422, "x", undefined, "two_factor_invalid")));
    await show();
    await password();
    await act(async () => typeCode("000000"));
    expect(
      await screen.findByText("That code is not right. Enter the newest code from your app."),
    ).toBeTruthy();
    expect(tokenStore.getAccess()).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Enter your code" })).toBeTruthy();
  });

  it("says how long to wait after too many wrong codes", async () => {
    sessionWith(vi.fn().mockRejectedValue(new ApiError(429, "x", undefined, "two_factor_locked")));
    await show();
    await password();
    await act(async () => typeCode("000000"));
    expect(await screen.findByText("Too many wrong codes. Try again in 15 minutes.")).toBeTruthy();
  });

  it("takes a recovery code instead, behind its switch", async () => {
    const complete = vi.fn().mockResolvedValue("tok-2");
    sessionWith(complete);
    await show();
    await password();
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
    fireEvent.change(screen.getByLabelText("Recovery code"), { target: { value: "abcde-12345" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continue" })));
    await screen.findByText("Home");
    expect(complete).toHaveBeenCalledWith(
      expect.anything(),
      CHALLENGE,
      { recoveryCode: "abcde-12345" },
      false,
    );
  });

  it("goes back to the password when the step has ended", async () => {
    sessionWith(
      vi.fn().mockRejectedValue(new ApiError(422, "x", undefined, "two_factor_challenge_expired")),
    );
    await show();
    await password();
    await act(async () => typeCode("123456"));
    await screen.findByRole("heading", { level: 1, name: "Sign in" });
    expect(
      screen.getByText("That sign-in step has ended. Sign in with your password again."),
    ).toBeTruthy();
    await waitFor(() => expect(tokenStore.getAccess()).toBeNull());
  });
});

describe("signing in by phone number", () => {
  function sessionWithPhone(phoneSignIn: boolean) {
    const login = vi.fn().mockResolvedValue("tok-9");
    adapter.session = {
      name: "test",
      refresh: "none",
      phoneSignIn,
      login,
      profile: async () => ({ id: "u1", name: "Ana", email: "ana@example.test", roles: ["admin"] }),
      logout: vi.fn().mockResolvedValue(undefined),
    };
    return login;
  }

  async function submit(identifier: string) {
    fireEvent.change(await screen.findByLabelText(/Email/), { target: { value: identifier } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret123" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign in" })));
  }

  it("takes an email or a phone number where the service signs in by phone", async () => {
    const login = sessionWithPhone(true);
    await show();
    expect(await screen.findByLabelText("Email or phone number")).toBeTruthy();
    await submit("0812 3456 7890");
    await screen.findByText("Home");
    expect(login).toHaveBeenCalledWith(expect.anything(), "0812 3456 7890", "secret123", false);
  });

  it("still takes an email there", async () => {
    const login = sessionWithPhone(true);
    await show();
    await submit("ana@example.test");
    await screen.findByText("Home");
    expect(login).toHaveBeenCalledWith(expect.anything(), "ana@example.test", "secret123", false);
  });

  it("refuses what is neither an email nor a number, without asking the service", async () => {
    const login = sessionWithPhone(true);
    await show();
    await submit("ana");
    expect(await screen.findByText("Enter an email address or a phone number")).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });

  it("asks for an email alone where the service does not sign in by phone", async () => {
    const login = sessionWithPhone(false);
    await show();
    expect(await screen.findByLabelText("Email")).toBeTruthy();
    await submit("0812 3456 7890");
    expect(await screen.findByText("Invalid email format")).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });

  it("says one thing when the pair is refused, naming neither", async () => {
    const login = sessionWithPhone(true);
    login.mockRejectedValue(new ApiError(401, "x", undefined, "invalid_credentials"));
    await show();
    await submit("0812 3456 7890");
    expect(
      await screen.findByText(
        "The email or phone number, or the password, does not match. Check them, then sign in again.",
      ),
    ).toBeTruthy();
  });
});

describe("two-factor required by the service's policy", () => {
  const ENROLMENT: SignInChallenge = { kind: "enrolment", challenge: "en-1" };
  const SETUP = {
    secret: "JBSWY3DPEHPK3PXP",
    otpauthUrl: "otpauth://totp/Acme:ana?secret=JBSWY3DPEHPK3PXP",
  };

  function sessionEnrolling(
    confirm = vi
      .fn()
      .mockResolvedValue({ token: "tok-e", recoveryCodes: ["AAAAA-11111", "BBBBB-22222"] }),
  ) {
    const start = vi.fn().mockResolvedValue(SETUP);
    adapter.session = {
      name: "test",
      refresh: "none",
      login: vi.fn().mockResolvedValue(ENROLMENT),
      enrolAtSignIn: { start, confirm },
      profile: async () => ({ id: "u1", name: "Ana", email: "ana@example.test", roles: ["admin"] }),
      logout: vi.fn().mockResolvedValue(undefined),
    };
    return { start, confirm };
  }

  async function signIn() {
    fireEvent.change(await screen.findByLabelText("Email"), {
      target: { value: "ana@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret123" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Sign in" })));
  }

  it("sets two-factor up during the sign-in: QR code, key by hand, a code, then the recovery codes once", async () => {
    const { start, confirm } = sessionEnrolling();
    await show();
    await signIn();
    await screen.findByRole("heading", { level: 1, name: "Switch on two-factor sign-in" });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Set up two-factor sign-in" })),
    );
    expect(start).toHaveBeenCalledWith(expect.anything(), ENROLMENT);
    // The QR code is drawn from the otpauth address here, and the key is offered by hand.
    expect(screen.getByAltText("QR code for the authenticator app").getAttribute("src")).toMatch(
      /^data:image\/svg\+xml/,
    );
    expect(document.querySelector("[data-two-factor-secret]")?.textContent).toBe(
      "JBSW Y3DP EHPK 3PXP",
    );
    await act(async () => typeCode("123456"));
    expect(confirm).toHaveBeenCalledWith(expect.anything(), ENROLMENT, "123456");
    expect(await screen.findByText("AAAAA-11111")).toBeTruthy();
    // Not signed in yet: the codes stay on screen until they were put away.
    expect(tokenStore.getAccess()).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "I have saved them" })),
    );
    await screen.findByText("Home");
    expect(tokenStore.getAccess()).toBe("tok-e");
  });

  it("says a wrong confirming code is wrong and keeps the step", async () => {
    sessionEnrolling(
      vi.fn().mockRejectedValue(new ApiError(422, "x", undefined, "MFA_CODE_INVALID")),
    );
    adapter.session = { ...adapter.session, twoFactorCodes: { invalid: "MFA_CODE_INVALID" } };
    await show();
    await signIn();
    await act(async () =>
      fireEvent.click(await screen.findByRole("button", { name: "Set up two-factor sign-in" })),
    );
    await act(async () => typeCode("000000"));
    expect(
      await screen.findByText("That code is not right. Enter the newest code from your app."),
    ).toBeTruthy();
    expect(tokenStore.getAccess()).toBeNull();
  });

  it("sends the person back to the password when the held sign-in has ended", async () => {
    const { start } = sessionEnrolling();
    start.mockRejectedValue(new ApiError(401, "x", undefined, "MFA_CHALLENGE_INVALID"));
    adapter.session = { ...adapter.session, twoFactorCodes: { expired: "MFA_CHALLENGE_INVALID" } };
    await show();
    await signIn();
    await act(async () =>
      fireEvent.click(await screen.findByRole("button", { name: "Set up two-factor sign-in" })),
    );
    expect(
      await screen.findByText("That sign-in step has ended. Sign in with your password again."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("signs in inside the grace and says from when two-factor is required, until dismissed", async () => {
    const DUE = inAMonth();
    adapter.session = {
      name: "test",
      refresh: "none",
      login: vi.fn().mockResolvedValue({
        kind: "signed-in",
        token: "tok-g",
        twoFactorDueAt: DUE,
      }),
      profile: async () => ({ id: "u1", name: "Ana", email: "ana@example.test", roles: ["admin"] }),
      logout: vi.fn().mockResolvedValue(undefined),
    };
    await show();
    await signIn();
    await screen.findByText("Home");
    expect(tokenStore.getAccess()).toBe("tok-g");
    const notice = document.querySelector("[data-two-factor-grace]") as HTMLElement;
    expect(notice.textContent).toContain("Two-factor sign-in is required from");
    expect(notice.textContent).toContain(String(new Date(DUE).getFullYear()));
    expect(tokenStore.getTwoFactorDue()).toBe(DUE);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Hide" })));
    expect(document.querySelector("[data-two-factor-grace]")).toBeNull();
  });

  it("keeps the reminder through a reload, which the service gives no grace date again", async () => {
    tokenStore.setTwoFactorDue(inAMonth());
    sessionWith(vi.fn());
    await show("/");
    await screen.findByText("Home");
    expect(document.querySelector("[data-two-factor-grace]")).not.toBeNull();
  });

  it("draws no reminder once the grace has ended", async () => {
    tokenStore.setTwoFactorDue(yesterday());
    sessionWith(vi.fn());
    await show("/");
    await screen.findByText("Home");
    expect(document.querySelector("[data-two-factor-grace]")).toBeNull();
  });

  it("drops the reminder, and what was kept of it, once two-factor is switched on", async () => {
    tokenStore.setTwoFactorDue(inAMonth());
    sessionWith(vi.fn());
    await show("/");
    await screen.findByText("Home");
    expect(document.querySelector("[data-two-factor-grace]")).not.toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Switched on" })));
    expect(document.querySelector("[data-two-factor-grace]")).toBeNull();
    expect(tokenStore.getTwoFactorDue()).toBeNull();
  });
});

describe("the sign-in page after a session ended on its own", () => {
  it("says why, until the next sign-in begins", async () => {
    const ended = await import("@/auth/sessionEnded");
    ended.setSessionEndReasons([{ code: "session_over", text: () => "Your session ended." }]);
    ended.noteSessionEnded("session_over");
    sessionWith(vi.fn());
    await show();
    expect(await screen.findByText("Your session ended.")).toBeTruthy();
    ended.clearSessionEnded();
  });

  it("says nothing when the session did not end for a reason", async () => {
    sessionWith(vi.fn());
    await show();
    await screen.findByLabelText("Email");
    expect(screen.queryByText("Your session ended.")).toBeNull();
  });
});
