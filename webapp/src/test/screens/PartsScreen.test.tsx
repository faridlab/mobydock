import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PartsScreen } from "./PartsScreen";

afterEach(cleanup);

const show = (role: "member" | "owner") =>
  render(
    <MantineProvider>
      <PartsScreen role={role} />
    </MantineProvider>,
  );

describe("the parts fixture screen", () => {
  it("locks the refund and the payout section for a member, with the reasons", () => {
    show("member");
    expect((screen.getByRole("button", { name: "Refund" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Only an owner can refund")).toBeTruthy();
    expect(screen.getByLabelText("Payout minimum").matches(":disabled")).toBe(true);
  });

  it("leaves them open for an owner", () => {
    show("owner");
    expect((screen.getByRole("button", { name: "Refund" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.getByLabelText("Payout minimum").matches(":disabled")).toBe(false);
    expect(screen.queryByText("Only an owner can refund")).toBeNull();
  });

  it("draws the history grouped, with the now line, and the money fields in minor units", () => {
    show("member");
    const history = screen.getByRole("list", { name: "Order history" });
    expect(history.getAttribute("data-connector")).toBe("dotted");
    expect(history.querySelectorAll("li[data-now]")).toHaveLength(1);
    expect(history.querySelector('li[aria-current="step"]')?.textContent).toContain("Packed");
    expect((screen.getByLabelText(/Shipping fee/) as HTMLInputElement).value).toBe("15.000");
    expect(screen.getByTestId("fee").textContent).toBe("1500000");
    fireEvent.change(screen.getByLabelText(/Price \(dollars\)/), { target: { value: "99.9" } });
    expect(screen.getByTestId("price").textContent).toBe("9990");
  });
});
