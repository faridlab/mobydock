import { Button, MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EmptyState } from "./primitives";
import { SkeletonLines } from "./SkeletonLines";

afterEach(cleanup);

const show = (node: React.ReactNode) => render(<MantineProvider>{node}</MantineProvider>);

describe("EmptyState", () => {
  it("names what goes there, says how it gets there, and offers one action", () => {
    show(
      <EmptyState
        title="No orders yet"
        body="Orders appear here once a buyer checks out."
        actions={<Button>Share the store</Button>}
      />,
    );
    expect(screen.getByText("No orders yet")).toBeTruthy();
    expect(screen.getByText("Orders appear here once a buyer checks out.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share the store" })).toBeTruthy();
  });
});

describe("SkeletonLines", () => {
  it("stands in for the content as a busy status, a title bar and the lines asked for", () => {
    const { container } = show(<SkeletonLines lines={3} label="Loading the order" />);
    const status = screen.getByRole("status", { name: "Loading the order" });
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelectorAll(".mantine-Skeleton-root")).toHaveLength(4);
  });
});
