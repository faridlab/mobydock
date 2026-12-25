import { MantineProvider } from "@mantine/core";
import { cleanup, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Avatar } from "./primitives";

/**
 * A person with no photo, or a photo that fails to load, lands on their monogram rather than an empty circle, and
 * keeps one colour wherever they appear.
 */
afterEach(cleanup);

/** Found by its monogram: MantineProvider injects style nodes ahead of the component. */
function disc(node: ReactNode): HTMLElement {
  const { container } = render(<MantineProvider>{node}</MantineProvider>);
  return within(container).getByText("AM");
}

describe("Avatar", () => {
  it("shows the monogram when there is no photo", () => {
    const el = disc(<Avatar seed="Alex Morgan">AM</Avatar>);
    expect(el.textContent).toBe("AM");
    expect(el.querySelector("img")).toBeNull();
  });

  it("keeps the monogram underneath a photo, so a broken address still reads", () => {
    const el = disc(
      <Avatar seed="Alex Morgan" src="/nope.jpg">
        AM
      </Avatar>,
    );
    expect(el.querySelector("img")?.getAttribute("src")).toBe("/nope.jpg");
    expect(el.textContent).toBe("AM");
  });

  it("colours by the person, not by the monogram", () => {
    const a = disc(<Avatar seed="Alex Morgan">AM</Avatar>).style.background;
    const again = disc(<Avatar seed="Alex Morgan">AM</Avatar>).style.background;
    const other = disc(<Avatar seed="Fiona Hart">AM</Avatar>).style.background;
    expect(a).not.toBe("");
    expect(again).toBe(a);
    expect(other).not.toBe(a);
  });
});
