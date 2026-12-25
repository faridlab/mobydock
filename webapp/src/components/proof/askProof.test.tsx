import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { theme } from "@/components/theme/theme";
import { refusal } from "@/test/people";
import { asksForProof, withProof } from "./askProof";

const PROMPT = { title: "Confirm it is you", body: "This change needs your password." };

function mount() {
  render(
    <MantineProvider env="test" theme={theme}>
      <ModalsProvider>
        <div />
      </ModalsProvider>
    </MantineProvider>,
  );
}

afterEach(cleanup);

describe("withProof", () => {
  it("runs the write once, without proof, where the service asks for none", async () => {
    mount();
    const send = vi.fn(async () => "saved");
    expect(await withProof(send, PROMPT)).toBe("saved");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(undefined);
  });

  it("asks for the password when the service refuses without it, then sends it", async () => {
    mount();
    const send = vi
      .fn()
      .mockRejectedValueOnce(refusal(422, "current_password_invalid"))
      .mockResolvedValueOnce("saved");
    const done = withProof(send, PROMPT);
    fireEvent.change(await screen.findByLabelText("Your password"), {
      target: { value: "secret-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await done).toBe("saved");
    expect(send).toHaveBeenLastCalledWith({ password: "secret-pass" });
  });

  it("keeps the dialog's text off the header's rule", async () => {
    mount();
    const send = vi.fn().mockRejectedValue(refusal(422, "current_password_invalid"));
    const outcome = withProof(send, PROMPT).catch((e) => e);
    const text = await screen.findByText(PROMPT.body);
    const body = text.closest<HTMLElement>(".mantine-Modal-body");
    expect(body?.style.paddingTop).toBe("var(--mb-padding)");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await outcome;
  });

  it("asks again, saying so, when the proof was wrong", async () => {
    mount();
    const send = vi
      .fn()
      .mockRejectedValueOnce(refusal(422, "current_password_invalid"))
      .mockRejectedValueOnce(refusal(422, "current_password_invalid"))
      .mockResolvedValueOnce("saved");
    const done = withProof(send, PROMPT);
    fireEvent.change(await screen.findByLabelText("Your password"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await screen.findByText("That password is not right.");
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "right" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(await done).toBe("saved");
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("throws the first refusal when the person closes the dialog", async () => {
    mount();
    const first = refusal(422, "current_password_invalid");
    const send = vi.fn().mockRejectedValue(first);
    const done = withProof(send, PROMPT);
    const outcome = done.catch((e) => e);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await outcome).toBe(first);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not ask for any other refusal", async () => {
    mount();
    const other = refusal(422, "ownership_transfer_open");
    const send = vi.fn().mockRejectedValue(other);
    await expect(withProof(send, PROMPT)).rejects.toBe(other);
    await waitFor(() => expect(screen.queryByLabelText("Your password")).toBeNull());
    expect(asksForProof(other)).toBe(false);
    expect(asksForProof(refusal(422, "two_factor_invalid"))).toBe(true);
  });
});
