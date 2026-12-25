import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionAdapter, SignInPhone, SignInPhoneAdapter } from "@/lib/api/adapters/types";

const { adapter } = vi.hoisted(() => ({ adapter: { session: {} as Partial<SessionAdapter> } }));

vi.mock("@/lib/api/adapters", () => ({
  get session() {
    return adapter.session;
  },
  wire: { credentials: "omit", request: (r: unknown) => r, response: (r: unknown) => r },
}));

const { ApiError } = await import("@/lib/api/client");
const { SignInPhoneSection } = await import("./SignInPhoneSection");

function show(initial: SignInPhone | null) {
  const phone = {
    read: vi.fn(async () => initial),
    change: vi.fn(
      async (_http: unknown, input: { phone: string | null }): Promise<SignInPhone> => ({
        phone: input.phone,
        canChange: true,
      }),
    ),
  } satisfies SignInPhoneAdapter;
  adapter.session = { signInPhone: phone };
  render(
    <MantineProvider>
      <SignInPhoneSection />
    </MantineProvider>,
  );
  return phone;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
  cleanup();
  adapter.session = {};
});

describe("the sign-in phone number on the account page", () => {
  it("changes the number with the current password", async () => {
    const phone = show({ phone: "+6281234567890", canChange: true });
    fireEvent.click(await screen.findByRole("button", { name: "Change number" }));
    type("New phone number", "0877 1111 2222");
    expect(screen.getByRole("button", { name: "Save number" }).hasAttribute("disabled")).toBe(true);
    type("Current password", "rahasia");
    fireEvent.click(screen.getByRole("button", { name: "Save number" }));
    expect(await screen.findByText("0877 1111 2222")).toBeTruthy();
    expect(phone.change).toHaveBeenCalledWith(expect.anything(), {
      phone: "0877 1111 2222",
      password: "rahasia",
    });
  });

  it("removes the number", async () => {
    const phone = show({ phone: "+6281234567890", canChange: true });
    fireEvent.click(await screen.findByRole("button", { name: "Remove number" }));
    type("Current password", "rahasia");
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove the number" }));
    expect(await screen.findByText("No number yet")).toBeTruthy();
    expect(phone.change).toHaveBeenCalledWith(expect.anything(), {
      phone: null,
      password: "rahasia",
    });
  });

  it("puts a refused number under its field", async () => {
    const phone = show({ phone: null, canChange: true });
    phone.change.mockRejectedValueOnce(
      new ApiError(
        422,
        "This phone number cannot be used to sign in.",
        undefined,
        "phone_unavailable",
      ),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add a number" }));
    type("New phone number", "081200000000");
    type("Current password", "rahasia");
    fireEvent.click(screen.getByRole("button", { name: "Save number" }));
    expect(await screen.findByText("This phone number cannot be used to sign in.")).toBeTruthy();
  });

  it("draws nothing for an account that signs in with no number", async () => {
    const phone = show({ phone: null, canChange: false });
    await waitFor(() => expect(phone.read).toHaveBeenCalled());
    expect(screen.queryByText("Sign-in phone number")).toBeNull();
  });
});
