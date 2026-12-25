import { MantineProvider } from "@mantine/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setTermsUrl } from "@/auth/registration";
import { setAuthAside } from "./authFrame";
import { ForgotPasswordPage } from "./ForgotPasswordPage";
import { RegisterPage } from "./RegisterPage";
import { VerifyEmailPage } from "./VerifyEmailPage";

async function show(Page: () => React.ReactNode, path = "/") {
  const router = createRouter({
    routeTree: createRootRoute({ component: Page }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );
}

afterEach(() => {
  cleanup();
  setTermsUrl(null);
  setAuthAside(null);
});

describe("the signed-out pages", () => {
  it("share one card: the action as the title, a full-width pill, one link under the card", async () => {
    await show(ForgotPasswordPage);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Reset your password" }),
    ).toBeTruthy();
    const submit = screen.getByRole("button", { name: "Send reset link" });
    expect(submit.getAttribute("data-block")).toBe("true");
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe(
      "/login",
    );
  });

  it("names the register page's action in sentence case and links the terms when the product has them", async () => {
    setTermsUrl("https://example.com/terms");
    await show(RegisterPage);
    expect(await screen.findByRole("heading", { level: 1, name: "Register" })).toBeTruthy();
    const terms = screen.getByRole("link", { name: "terms and conditions" });
    expect(terms.getAttribute("href")).toBe("https://example.com/terms");
    expect(terms.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("asks for the code in six empty boxes, the first one ready to type in", async () => {
    await show(VerifyEmailPage, "/?email=a%40example.com");
    const boxes = await screen.findAllByLabelText(/Digit \d of the code/);
    expect(boxes).toHaveLength(6);
    for (const box of boxes) expect(box.getAttribute("placeholder")).toBe("");
    expect(document.activeElement).toBe(boxes[0]);
  });

  it("splits in two when the product gives a panel: the panel beside, the form without a card", async () => {
    setAuthAside(() => <p>Made for the shop's staff</p>);
    await show(ForgotPasswordPage);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Reset your password" }),
    ).toBeTruthy();
    const panel = screen.getByText("Made for the shop's staff").closest("aside");
    expect(panel?.hasAttribute("data-auth-aside")).toBe(true);
    const form = screen.getByRole("heading", { level: 1 }).closest("section");
    expect(form?.getAttribute("data-split")).toBe("true");
  });

  it("keeps the single card when no panel is given", async () => {
    await show(ForgotPasswordPage);
    await screen.findByRole("heading", { level: 1, name: "Reset your password" });
    expect(document.querySelector("[data-auth-aside]")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1 }).closest("section")?.hasAttribute("data-split"),
    ).toBe(false);
  });

  it("asks for the email with the placeholder its messages give", async () => {
    await show(ForgotPasswordPage);
    expect((await screen.findByLabelText(/Email/)).getAttribute("placeholder")).toBe(
      "user@example.com",
    );
  });
});
