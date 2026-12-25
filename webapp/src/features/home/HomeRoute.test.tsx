import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setHomeScreen } from "@/shell/home";
import { HomeRoute } from "./HomeRoute";

vi.mock("./AppsHomePage", () => ({ AppsHomePage: () => <p>apps page</p> }));

afterEach(() => {
  cleanup();
  setHomeScreen(null);
});

describe("the screen at /", () => {
  it("is the apps page until a product names a home screen", () => {
    render(<HomeRoute />);
    expect(screen.getByText("apps page")).toBeTruthy();
  });

  it("is the product's own screen once it is named, and the apps page again after it is cleared", () => {
    setHomeScreen(() => <p>product home</p>);
    const view = render(<HomeRoute />);
    expect(screen.getByText("product home")).toBeTruthy();
    expect(screen.queryByText("apps page")).toBeNull();
    setHomeScreen(null);
    view.rerender(<HomeRoute />);
    expect(screen.getByText("apps page")).toBeTruthy();
  });
});
