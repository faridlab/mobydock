import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tableRoom, useStacked } from "./useStacked";

const Probe = ({ room }: { room?: number }) => {
  const { ref, stacked } = useStacked(room);
  return <div ref={ref}>{stacked ? "stacked" : "table"}</div>;
};
const drawnAt = (width: number, room?: number) => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width } as DOMRect);
  render(<Probe room={room} />);
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useStacked", () => {
  it("stacks a table whose columns need more than the room there is", () => {
    drawnAt(820, 840);
    expect(screen.getByText("stacked")).toBeTruthy();
  });

  it("keeps the table where its columns fit, and still stacks every one under 640px", () => {
    drawnAt(820, 800);
    expect(screen.getByText("table")).toBeTruthy();
    cleanup();
    drawnAt(630, 400);
    expect(screen.getByText("stacked")).toBeTruthy();
  });

  it("counts the px widths, and the least a column without one can be", () => {
    expect(tableRoom([36, "112px", undefined, "30%"])).toBe(36 + 112 + 120 + 120);
  });
});
