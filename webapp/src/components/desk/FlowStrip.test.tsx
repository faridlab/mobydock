import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FlowStrip } from "./FlowStrip";

vi.mock("@/paths", () => ({ useGo: () => () => {} }));

afterEach(cleanup);

const steps = [
  { key: "ask", label: "Ask", who: "you" },
  { key: "decide", label: "Manager decides", who: "manager" },
  { key: "done", label: "Days land on the sheet", who: "the system" },
] as const;

const states = () =>
  [...document.querySelectorAll("li")].map((li) => li.getAttribute("data-state"));

describe("FlowStrip", () => {
  it("rings the step the work stands at and marks the ones before it done", () => {
    render(<FlowStrip title="Taking time off" steps={steps} current="decide" />);
    expect(states()).toEqual(["done", "now", "todo"]);
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain(
      "Manager decides",
    );
  });

  it("rings nothing when nothing says where the work stands", () => {
    // A ring in the wrong place is worse than none: with no record to read,
    // every step reads as still to come.
    render(<FlowStrip title="Taking time off" steps={steps} current={null} />);
    expect(states()).toEqual(["todo", "todo", "todo"]);
    expect(document.querySelector('[aria-current="step"]')).toBeNull();
  });
});
