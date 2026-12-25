import { MantineProvider } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, TwoFactorAdapter, TwoFactorStatus } from "@/lib/api/adapters/types";
import { queryClient } from "@/lib/query/queryClient";

/**
 * Two-factor sign-in on the account page: switching it on (password, the key, a code), the recovery codes shown
 * once, switching it off; and the screen a person meets when the service refuses them until it is on.
 */
const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { AuthProvider } = await import("@/auth/AuthProvider");
const { tokenStore } = await import("@/auth/tokenStore");
const { ApiError, TWO_FACTOR_ENROLLMENT_EVENT } = await import("@/lib/api/client");
const { TwoFactorPanel, TwoFactorSection } = await import("./TwoFactorSection");
const { AppLayout } = await import("@/components/AppLayout");

const OFF: TwoFactorStatus = { enabled: false, confirmedAt: null, recoveryCodesLeft: 0 };
const ON: TwoFactorStatus = {
  enabled: true,
  confirmedAt: "2026-12-01T09:00:00Z",
  recoveryCodesLeft: 8,
};
const CODES = ["aaaa-1111", "bbbb-2222", "cccc-3333", "dddd-4444"];

function fake(initial: TwoFactorStatus) {
  const box = { state: initial };
  return {
    status: vi.fn(async (): Promise<TwoFactorStatus> => box.state),
    enable: vi.fn(async () => ({
      secret: "JBSWY3DPEHPK3PXP",
      otpauthUrl: "otpauth://totp/x",
      qrSvg: "<svg xmlns='http://www.w3.org/2000/svg'/>",
    })),
    confirm: vi.fn(async (): Promise<string[]> => {
      box.state = ON;
      return CODES;
    }),
    disable: vi.fn(async (): Promise<void> => {
      box.state = OFF;
    }),
    regenerateRecoveryCodes: vi.fn(async (): Promise<string[]> => CODES),
  } satisfies TwoFactorAdapter;
}

const wrap = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider>{node}</MantineProvider>
    </QueryClientProvider>,
  );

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

describe("the two-factor section when a product does not let people switch it off", () => {
  it("leaves out the switch-off button and says why in its place", async () => {
    const tf = fake(ON);
    wrap(<TwoFactorPanel adapter={tf} allowDisable={false} disableNote="Ask an administrator." />);
    expect(await screen.findByText("Ask an administrator.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Switch off" })).toBeNull();
    // The rest of the panel still works.
    expect(screen.getByRole("button", { name: /new recovery codes/i })).toBeTruthy();
  });

  it("keeps the switch-off button when nothing says otherwise", async () => {
    wrap(<TwoFactorPanel adapter={fake(ON)} disableNote="Not shown without allowDisable=false." />);
    expect(await screen.findByRole("button", { name: "Switch off" })).toBeTruthy();
    expect(screen.queryByText(/Not shown/)).toBeNull();
  });
});

describe("the two-factor section", () => {
  it("switches on with the password, the key and a code, and shows the recovery codes once", async () => {
    const tf = fake(OFF);
    const enabled = vi.fn();
    wrap(<TwoFactorPanel adapter={tf} onEnabled={enabled} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch on" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continue" })));
    expect(tf.enable).toHaveBeenCalledWith(expect.anything(), "pw");

    // The QR code and the key typed by hand.
    expect(screen.getByAltText("QR code for the authenticator app")).toBeTruthy();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    await act(async () => typeCode("123456"));
    await waitFor(() => expect(tf.confirm).toHaveBeenCalledWith(expect.anything(), "123456"));

    // The codes, once, with copy and download; the key is gone from the screen.
    for (const c of CODES) expect(await screen.findByText(c)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy codes" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
    expect(screen.queryByText("JBSW Y3DP EHPK 3PXP")).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "I have saved them" })),
    );

    expect(await screen.findByText("On")).toBeTruthy();
    expect(screen.getByText(/8 recovery codes left/)).toBeTruthy();
    for (const c of CODES) expect(screen.queryByText(c)).toBeNull();
    expect(enabled).toHaveBeenCalledTimes(1);
  });

  it("asks no password where the backend asks none: switching on goes straight to the key", async () => {
    const tf = { ...fake(OFF), passwordFree: true };
    wrap(<TwoFactorPanel adapter={tf} />);
    const switchOn = await screen.findByRole("button", { name: "Switch on" });
    await act(async () => fireEvent.click(switchOn));
    expect(screen.queryByLabelText("Current password")).toBeNull();
    expect(tf.enable).toHaveBeenCalledWith(expect.anything(), "");
    expect(await screen.findByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
  });

  it("offers a retry when the key cannot be fetched without a password", async () => {
    const tf = { ...fake(OFF), passwordFree: true };
    tf.enable.mockRejectedValueOnce(new ApiError(503, "Service unavailable"));
    wrap(<TwoFactorPanel adapter={tf} />);
    const switchOn = await screen.findByRole("button", { name: "Switch on" });
    await act(async () => fireEvent.click(switchOn));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Please try again." })),
    );
    expect(await screen.findByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    expect(tf.enable).toHaveBeenCalledTimes(2);
  });

  it("switches off and renews with a code alone where the backend asks no password", async () => {
    const tf = { ...fake(ON), passwordFree: true };
    wrap(<TwoFactorPanel adapter={tf} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    expect(screen.queryByLabelText("Current password")).toBeNull();
    await act(async () => typeCode("123456"));
    const submit = screen
      .getAllByRole("button", { name: "Switch off" })
      .find((b) => b.getAttribute("type") === "submit");
    await act(async () => fireEvent.click(submit as HTMLElement));
    expect(tf.disable).toHaveBeenCalledWith(expect.anything(), { password: "", code: "123456" });
    expect(await screen.findByText("Off")).toBeTruthy();
  });

  it("says a wrong confirmation code is wrong and stays on the key", async () => {
    const tf = fake(OFF);
    tf.confirm.mockRejectedValueOnce(new ApiError(422, "x", undefined, "two_factor_invalid"));
    wrap(<TwoFactorPanel adapter={tf} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch on" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continue" })));
    await act(async () => typeCode("000000"));
    expect(
      await screen.findByText("That code is not right. Enter the newest code from your app."),
    ).toBeTruthy();
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
  });

  it("switches off with the password and a recovery code", async () => {
    const tf = fake(ON);
    wrap(<TwoFactorPanel adapter={tf} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
    fireEvent.change(screen.getByLabelText("Recovery code"), { target: { value: "aaaa-1111" } });
    const submit = screen
      .getAllByRole("button", { name: "Switch off" })
      .find((b) => b.getAttribute("type") === "submit");
    await act(async () => fireEvent.click(submit as HTMLElement));
    expect(tf.disable).toHaveBeenCalledWith(expect.anything(), {
      password: "pw",
      recoveryCode: "aaaa-1111",
    });
    expect(await screen.findByText("Off")).toBeTruthy();
  });

  it("renews the recovery codes with the password and a code from the app, with no recovery switch", async () => {
    const tf = fake(ON);
    wrap(<TwoFactorPanel adapter={tf} />);
    fireEvent.click(await screen.findByRole("button", { name: "New recovery codes" }));
    expect(screen.queryByRole("button", { name: "Use a recovery code" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
    await act(async () => typeCode("123456"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make new codes" })));
    expect(tf.regenerateRecoveryCodes).toHaveBeenCalledWith(expect.anything(), {
      password: "pw",
      code: "123456",
    });
  });

  it("marks a wrong password under the password when switching off", async () => {
    const tf = fake(ON);
    tf.disable.mockRejectedValueOnce(
      new ApiError(
        422,
        "x",
        { current_password: "The password is incorrect." },
        "validation_failed",
      ),
    );
    wrap(<TwoFactorPanel adapter={tf} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch off" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "bad" } });
    await act(async () => typeCode("123456"));
    const submit = screen
      .getAllByRole("button", { name: "Switch off" })
      .find((b) => b.getAttribute("type") === "submit");
    await act(async () => fireEvent.click(submit as HTMLElement));
    expect(await screen.findByText("The password is not right.")).toBeTruthy();
  });
});

describe("the two-factor settings section", () => {
  it("tells its screen once two-factor is on, so the screen can drop its reminder", async () => {
    adapter.session = { name: "test", refresh: "none", twoFactor: fake(OFF) };
    const enabled = vi.fn();
    wrap(<TwoFactorSection onEnabled={enabled} />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch on" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continue" })));
    await act(async () => typeCode("123456"));
    await screen.findByText(CODES[0] as string);
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "I have saved them" })),
    );
    expect(enabled).toHaveBeenCalledTimes(1);
  });
});

describe("the two-factor enrolment screen", () => {
  it("takes the place of the app when the service asks for two-factor, and lifts once it is on", async () => {
    const tf = fake(OFF);
    adapter.session = {
      name: "test",
      refresh: "none",
      profile: async () => ({ id: "u1", name: "Ana", email: "a@b.c", roles: ["owner"] }),
      logout: vi.fn().mockResolvedValue(undefined),
      twoFactor: tf,
    };
    tokenStore.set("tok");
    // The app's own screens need a router; until the refusal the stand-in says "App", after it the real layout
    // draws, which must answer with the enrolment screen alone.
    const { useAuth } = await import("@/auth/AuthProvider");
    function Gate() {
      const { status, twoFactorRequired } = useAuth();
      if (status !== "authenticated") return <p>wait</p>;
      return twoFactorRequired ? <AppLayout /> : <p>App</p>;
    }
    wrap(
      <AuthProvider>
        <Gate />
      </AuthProvider>,
    );
    await screen.findByText("App");
    act(() => {
      window.dispatchEvent(new Event(TWO_FACTOR_ENROLLMENT_EVENT));
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Switch on two-factor sign-in" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "Switch on" }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "pw" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continue" })));
    await act(async () => typeCode("123456"));
    await act(async () =>
      fireEvent.click(await screen.findByRole("button", { name: "I have saved them" })),
    );
    expect(await screen.findByText("App")).toBeTruthy();
  });
});
