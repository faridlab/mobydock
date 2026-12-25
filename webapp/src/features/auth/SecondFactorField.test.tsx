import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SignInAnswer } from "@/lib/api/adapters/types";

const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { NO_SECOND_FACTOR, SecondFactorField, secondFactorReady } = await import(
  "./SecondFactorField"
);
const { useTwoFactorEnabled } = await import("./useTwoFactorEnabled");

afterEach(() => {
  cleanup();
  adapter.session = {};
});

describe("secondFactorReady", () => {
  it("wants six digits, or a recovery code of any length", () => {
    expect(secondFactorReady({ code: "12345" })).toBe(false);
    expect(secondFactorReady({ code: "123456" })).toBe(true);
    expect(secondFactorReady({ recoveryCode: "  " })).toBe(false);
    expect(secondFactorReady({ recoveryCode: "abcd-1234" })).toBe(true);
  });
});

describe("SecondFactorField", () => {
  function Harness({ error, seen }: { error?: string; seen: (a: SignInAnswer) => void }) {
    const [value, setValue] = useState<SignInAnswer>(NO_SECOND_FACTOR);
    return (
      <MantineProvider>
        <SecondFactorField
          value={value}
          error={error}
          onChange={(next) => {
            seen(next);
            setValue(next);
          }}
        />
      </MantineProvider>
    );
  }

  it("takes six digits, and switches to a recovery code and back, clearing what was typed", () => {
    const seen = vi.fn();
    render(<Harness seen={seen} />);
    for (const [i, d] of [..."123456"].entries()) {
      fireEvent.change(screen.getByLabelText(`Digit ${i + 1} of the code`), {
        target: { value: d },
      });
    }
    expect(seen).toHaveBeenLastCalledWith({ code: "123456" });

    fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
    expect(seen).toHaveBeenLastCalledWith({ recoveryCode: "" });
    fireEvent.change(screen.getByLabelText("Recovery code"), { target: { value: "aaaa-1111" } });
    expect(seen).toHaveBeenLastCalledWith({ recoveryCode: "aaaa-1111" });

    fireEvent.click(screen.getByRole("button", { name: "Use a code from the app" }));
    expect(seen).toHaveBeenLastCalledWith({ code: "" });
    expect(screen.getByLabelText("Digit 1 of the code")).toBeTruthy();
  });

  it("draws the error under the boxes, and under the recovery field", () => {
    const seen = vi.fn();
    render(<Harness seen={seen} error="That code is wrong." />);
    expect(screen.getByRole("alert").textContent).toBe("That code is wrong.");
    fireEvent.click(screen.getByRole("button", { name: "Use a recovery code" }));
    expect(screen.getByText("That code is wrong.")).toBeTruthy();
  });
});

describe("SecondFactorField options", () => {
  const props = { value: NO_SECOND_FACTOR, onChange: () => {} };

  it("can leave out its label, and its switch to a recovery code", () => {
    const { rerender } = render(
      <MantineProvider>
        <SecondFactorField {...props} />
      </MantineProvider>,
    );
    expect(screen.getByText("Code from the app")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use a recovery code" })).toBeTruthy();
    rerender(
      <MantineProvider>
        <SecondFactorField {...props} label={false} allowRecovery={false} />
      </MantineProvider>,
    );
    expect(screen.queryByText("Code from the app")).toBeNull();
    expect(screen.queryByRole("button", { name: "Use a recovery code" })).toBeNull();
  });

  it("says when the sixth digit is in", () => {
    const done = vi.fn();
    function Typing() {
      const [value, setValue] = useState<SignInAnswer>(NO_SECOND_FACTOR);
      return (
        <MantineProvider>
          <SecondFactorField value={value} onChange={setValue} onComplete={done} />
        </MantineProvider>
      );
    }
    render(<Typing />);
    for (const [i, d] of [..."123456"].entries()) {
      expect(done).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText(`Digit ${i + 1} of the code`), {
        target: { value: d },
      });
    }
    expect(done).toHaveBeenCalledWith({ code: "123456" });
  });
});

describe("useTwoFactorEnabled", () => {
  it("says what the account's status says, and stays null where the backend has no two-factor", async () => {
    const none = renderHook(() => useTwoFactorEnabled());
    expect(none.result.current).toBeNull();

    adapter.session = {
      twoFactor: {
        status: vi.fn(async () => ({ enabled: true, confirmedAt: null, recoveryCodesLeft: 8 })),
      },
    } as unknown as Partial<SessionAdapter>;
    const on = renderHook(() => useTwoFactorEnabled());
    await waitFor(() => expect(on.result.current).toBe(true));
  });

  it("stays null when the status cannot be read", async () => {
    adapter.session = {
      twoFactor: {
        status: vi.fn(async () => {
          throw new Error("offline");
        }),
      },
    } as unknown as Partial<SessionAdapter>;
    const failed = renderHook(() => useTwoFactorEnabled());
    await new Promise((r) => setTimeout(r, 20));
    expect(failed.result.current).toBeNull();
  });
});
