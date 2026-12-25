import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { breakable } from "./ProfileBand";

describe("breakable", () => {
  it("offers a line break after each separator of a record number", () => {
    const { container } = render(<h1>{breakable("INV/2026/04-0012")}</h1>);
    expect(container.textContent).toBe("INV/2026/04-0012");
    expect(container.querySelectorAll("wbr")).toHaveLength(3);
  });

  it("leaves a name without separators as plain text", () => {
    expect(breakable("Acme Supplies")).toBe("Acme Supplies");
  });
});
