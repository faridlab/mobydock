import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { RecordRoad } from "@/components/RecordRoad";
import type { AnyResourceDescriptor } from "@/crud/types";

const wrap = ({ children }: { children: ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MantineProvider>
);

const claim = {
  name: "expense",
  label: { singular: "Expense claim", plural: "Expense claims" },
  schema: { create: z.object({}), update: z.object({}), entity: z.object({ id: z.string() }) },
  lifecycle: {
    field: "state",
    states: ["draft", "submitted", "approved", "posted", "done", "refused"],
    terminal: ["refused"],
    sequence: true,
  },
  actions: [
    { id: "post", label: "Post", from: ["approved"] },
    {
      id: "settle",
      label: "Pay back",
      from: ["posted"],
      when: (r: Record<string, unknown>) => r.payment_mode !== "company_account",
      whyNot: "Paid from a company account, so nothing is owed back.",
    },
  ],
} as unknown as AnyResourceDescriptor;

describe("RecordRoad", () => {
  it("draws the road with each waiting move at the state that opens it", () => {
    render(<RecordRoad descriptor={claim} values={{ id: "e", state: "submitted" }} />, {
      wrapper: wrap,
    });
    const road = screen.getByRole("region", { name: "Next steps" });
    // The side-exit (refused) is off the road while the claim is on it.
    expect(within(road).queryByText("Refused")).toBeNull();
    const approved = within(road).getByText("Approved").closest("li") as HTMLElement;
    expect(approved.getAttribute("data-state")).toBe("later");
    expect(within(approved).getByText("Post")).toBeTruthy();
    const posted = within(road).getByText("Posted").closest("li") as HTMLElement;
    expect(within(posted).getByText("Pay back")).toBeTruthy();
    expect(
      within(road).getByText("Waiting for approval").closest("li")?.getAttribute("data-state"),
    ).toBe("now");
    expect(within(road).getByText("1 of 4 steps done")).toBeTruthy();
  });

  it("draws a road that reached a good end as finished, not stopped", () => {
    const ending = { ...claim, lifecycle: { ...claim.lifecycle, terminal: ["done", "refused"] } };
    render(
      <RecordRoad
        descriptor={ending as AnyResourceDescriptor}
        values={{ id: "e", state: "done" }}
      />,
      {
        wrapper: wrap,
      },
    );
    const road = screen.getByRole("region", { name: "Next steps" });
    // An ended road folds to one line; its steps open on a tap.
    expect(within(road).queryByRole("listitem")).toBeNull();
    fireEvent.click(within(road).getByRole("button", { name: "Show steps" }));
    const last = within(road).getByText("Done").closest("li") as HTMLElement;
    expect(last.getAttribute("data-state")).toBe("done");
    expect(within(road).queryByText("Ended here")).toBeNull();
    expect(within(road).getByText("4 of 4 done")).toBeTruthy();
  });

  it("draws a road that ended on a failure as stopped there", () => {
    render(<RecordRoad descriptor={claim} values={{ id: "e", state: "refused" }} />, {
      wrapper: wrap,
    });
    const road = screen.getByRole("region", { name: "Next steps" });
    fireEvent.click(within(road).getByRole("button", { name: "Show steps" }));
    const last = within(road).getByText("Refused").closest("li") as HTMLElement;
    expect(last.getAttribute("data-state")).toBe("ended");
    expect(within(last).getByText("Ended here")).toBeTruthy();
  });

  it("draws no road for a record at its start with nothing waiting ahead", () => {
    const contract = {
      ...claim,
      lifecycle: {
        field: "status",
        states: ["active", "decision_pending", "superseded", "ended"],
        terminal: ["superseded", "ended"],
      },
      actions: [
        {
          id: "decide",
          label: "Decide",
          from: ["active"],
          when: (r: Record<string, unknown>) => r.contract_type === "pkwt",
          whyNot: "Only a fixed-term (PKWT) contract is renewed or ended here.",
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(
      <RecordRoad
        descriptor={contract}
        values={{ id: "c", status: "active", contract_type: "pkwtt" }}
      />,
      {
        wrapper: wrap,
      },
    );
    expect(screen.queryByText("Next steps")).toBeNull();
    expect(
      screen.getByText("Only a fixed-term (PKWT) contract is renewed or ended here."),
    ).toBeTruthy();
  });

  it("says a move ruled out for this record once, instead of placing it on the road", () => {
    render(
      <RecordRoad
        descriptor={claim}
        values={{ id: "e", state: "posted", payment_mode: "company_account" }}
      />,
      { wrapper: wrap },
    );
    expect(screen.queryByText("opens here", { exact: false })).toBeNull();
    expect(screen.getByText("Pay back")).toBeTruthy();
    expect(screen.getByText("Paid from a company account, so nothing is owed back.")).toBeTruthy();
  });

  it("draws no road for states that are conditions rather than a sequence", () => {
    // An affiliate is pending, active or suspended: suspension is not a step ahead of being active.
    const affiliate = {
      ...claim,
      lifecycle: {
        field: "status",
        states: ["pending", "active", "suspended"],
        terminal: ["rejected"],
      },
      actions: [{ id: "reactivate", label: "Reactivate", from: ["suspended"] }],
    } as unknown as AnyResourceDescriptor;
    render(<RecordRoad descriptor={affiliate} values={{ id: "a", status: "active" }} />, {
      wrapper: wrap,
    });
    expect(screen.queryByText("Next steps")).toBeNull();
    expect(screen.queryByText("Reactivate")).toBeNull();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("draws no road for a sequence of a single state", () => {
    const single = {
      ...claim,
      lifecycle: { field: "state", states: ["open"], sequence: true },
      actions: [],
    } as unknown as AnyResourceDescriptor;
    render(<RecordRoad descriptor={single} values={{ id: "c", state: "open" }} />, {
      wrapper: wrap,
    });
    expect(screen.queryByRole("region")).toBeNull();
  });
});
