import { MantineProvider } from "@mantine/core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { YesNo } from "./primitives";

afterEach(cleanup);

describe("a flag on a row", () => {
  it("reads as a check or a dash with its word, never a status dot", () => {
    const { container } = render(
      <MantineProvider>
        <YesNo value />
        <YesNo value={false} />
      </MantineProvider>,
    );
    const [yes, no] = Array.from(container.querySelectorAll<HTMLElement>("[data-yes-no]"));
    expect(yes.textContent).toBe("Yes");
    expect(no.textContent).toBe("No");
    expect(yes.querySelector("svg")?.getAttribute("class")).toContain("icon-check");
    expect(no.querySelector("svg")?.getAttribute("class")).toContain("icon-minus");
    // No round 7px dot, the status pill's mark.
    expect(container.querySelector("span[style*='border-radius: 50%']")).toBeNull();
  });
});
