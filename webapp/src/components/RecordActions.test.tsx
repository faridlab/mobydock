import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { act, type ReactNode, useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { RecordActions } from "@/components/RecordActions";
import type { AnyResourceDescriptor, RecordAction } from "@/crud/types";
import { ApiError } from "@/lib/api/client";

/** The verb calls made, and the refusal the service answers with, if any. */
const calls: Record<string, unknown>[] = [];
let refusal: string | null = null;
/** A failure to throw as it is, for the cases that turn on its status. */
let failure: Error | null = null;
/** What the service answers a verb with. */
let answer: unknown = null;
/** Runs once the service has answered, as a re-read of the record would. */
let afterCall: (() => void) | null = null;
vi.mock("@/crud/verbCall", () => ({
  useVerbCall: () => ({
    mutateAsync: async (call: Record<string, unknown>) => {
      calls.push(call);
      if (refusal) throw new Error(refusal);
      if (failure) throw failure;
      afterCall?.();
      return answer;
    },
    error: null,
  }),
}));

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  // The reason box sizes itself to its text, which listens on document.fonts.
  Object.defineProperty(document, "fonts", {
    value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
    configurable: true,
  });
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const wrap = ({ children }: { children: ReactNode }) => (
  <MantineProvider>
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  </MantineProvider>
);

const ACTIONS: RecordAction[] = [
  {
    id: "post",
    label: "Post",
    role: "forward",
    verb: { path: () => "api/v1/payroll/entries/r1/post" },
    confirm: "Posting writes the salary journal.",
    done: "Posted. The journal is written.",
    facts: () => [
      { label: "Gross", value: "Rp 10.000" },
      { label: "Take-home", value: "Rp 8.000" },
    ],
  },
  {
    id: "cancel",
    label: "Cancel the run",
    role: "danger",
    verb: { path: () => "api/v1/payroll/entries/r1/cancel" },
    reason: "required",
    confirm: "Its slips are dropped.",
  },
];

const descriptor = {
  name: "payroll-entry",
  label: { singular: "Payroll run", plural: "Payroll runs" },
  schema: { create: z.object({}), update: z.object({}), entity: z.object({ id: z.string() }) },
  actions: ACTIONS,
} as unknown as AnyResourceDescriptor;

const renderIt = () =>
  render(
    <RecordActions
      descriptor={descriptor}
      row={{ id: "r1", status: "processed" }}
      identity={{ name: "September 2026", sub: "Horizon Perfika", status: "processed" }}
    />,
    { wrapper: wrap },
  );

describe("RecordActions", () => {
  beforeEach(() => {
    calls.length = 0;
    refusal = null;
    failure = null;
    answer = null;
    afterCall = null;
  });

  it("says what the server answered when the action builds its message from it", async () => {
    answer = { data: { pickup_code: "AB12" } };
    const pickup = {
      ...descriptor,
      actions: [
        {
          id: "ready",
          label: "Ready for pickup",
          verb: { path: () => "api/v1/admin/commerce/orders/o1/ready-for-pickup" },
          confirm: "The buyer is told to collect it.",
          done: (reply: unknown) => {
            const code = (reply as { data?: { pickup_code?: string } } | null)?.data?.pickup_code;
            return code
              ? `Ready for pickup. Pickup code ${code}: give it to the buyer now.`
              : "Ready.";
          },
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={pickup} row={{ id: "o1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Ready for pickup" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Ready for pickup/ }));
    expect(await screen.findByText(/Pickup code AB12/)).toBeTruthy();
    // The call itself raises no fixed notice: the line is built from the answer.
    expect(calls[0]).toMatchObject({ said: undefined, quiet: true });
  });

  it("shows the record, the figures and what it does, then says it was done in place", async () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText("September 2026").length).toBeGreaterThan(0);
    expect(within(dialog).getByText("Rp 10.000")).toBeTruthy();
    expect(within(dialog).getByText("Take-home")).toBeTruthy();
    expect(within(dialog).getByText("Posting writes the salary journal.")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: /^Post/ }));
    // The outcome is said in the dialog, and the call raises no notice of its own.
    expect(await within(dialog).findByRole("heading", { name: "Posted" })).toBeTruthy();
    expect(within(dialog).getByText("The journal is written.")).toBeTruthy();
    expect(calls[0]).toMatchObject({ path: "api/v1/payroll/entries/r1/post", quiet: true });
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("leaves out an action the record's state does not allow yet, rather than greying it", () => {
    const staged = {
      ...descriptor,
      lifecycle: { field: "status", states: ["draft", "processed", "posted"] },
      actions: [
        { ...ACTIONS[0], from: ["processed"] },
        {
          id: "settle",
          label: "Pay back",
          when: () => false,
          whyNot: "Paid from a company account, so nothing is owed back.",
        },
        { id: "note", label: "Add a note" },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={staged} row={{ id: "r1", status: "draft" }} />, {
      wrapper: wrap,
    });
    // Neither the move that opens later nor the one ruled out for this record is drawn.
    expect(screen.queryByRole("button", { name: "Post" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pay back" })).toBeNull();
    expect(document.querySelector("[data-disabled], [aria-disabled='true']")).toBeNull();
    expect(screen.getByRole("button", { name: "Add a note" })).toBeTruthy();
  });

  it("fills one pill only: the first forward move that can run", () => {
    const two = {
      ...descriptor,
      actions: [
        { id: "note", label: "Add a note" },
        { id: "approve", label: "Approve", role: "forward" },
        { id: "ship", label: "Ship", role: "forward" },
        { id: "void", label: "Void", role: "danger" },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={two} row={{ id: "r1" }} />, { wrapper: wrap });
    const filled = screen
      .getAllByRole("button")
      .filter((b) => b.getAttribute("data-variant") === "filled")
      .map((b) => b.textContent);
    expect(filled).toEqual(["Approve"]);
    expect(screen.getByRole("button", { name: "Ship" }).getAttribute("data-variant")).toBe(
      "default",
    );
  });

  it("keeps the moves a list row's menu holds (inMenu) behind a ⋯ button on the record, as buttons the rest", async () => {
    const many = {
      ...descriptor,
      actions: [
        { id: "approve", label: "Approve", role: "forward" },
        { id: "print", label: "Print label", inMenu: true, run: async () => {} },
        {
          id: "void",
          label: "Void",
          role: "danger",
          inMenu: true,
          verb: { path: () => "api/v1/r/r1/void" },
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={many} row={{ id: "r1" }} />, { wrapper: wrap });
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Print label" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Void" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /more|lain/i }));
    expect(await screen.findByText("Print label")).toBeTruthy();
    fireEvent.click(await screen.findByText("Void"));
    // The menu item starts the same dialog its button would.
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("offers a list row only a forward move, never a danger one", () => {
    const row = {
      ...descriptor,
      actions: [
        { id: "suspend", label: "Suspend", role: "danger" },
        { id: "note", label: "Add a note" },
        { id: "approve", label: "Approve", role: "forward" },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={row} row={{ id: "r1" }} compact />, { wrapper: wrap });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Approve"]);
  });

  it("asks before a danger move even when it has nothing else to say", async () => {
    const bare = {
      ...descriptor,
      actions: [
        {
          id: "suspend",
          label: "Suspend",
          role: "danger",
          verb: { path: () => "api/v1/affiliates/a1/suspend" },
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={bare} row={{ id: "a1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Suspend" }));
    const dialog = await screen.findByRole("dialog");
    expect(calls).toEqual([]);
    expect(
      within(dialog)
        .getByRole("button", { name: /^Suspend/ })
        .getAttribute("style"),
    ).toMatch(/red/);
  });

  it("draws a danger action as a neutral pill, and keeps the red for the dialog's final button", async () => {
    renderIt();
    const pill = screen.getByRole("button", { name: "Cancel the run" });
    expect(pill.getAttribute("data-variant")).toBe("default");
    expect(pill.getAttribute("style") ?? "").not.toMatch(/bb-bad|red/);

    fireEvent.click(pill);
    const dialog = await screen.findByRole("dialog");
    const go = within(dialog).getByRole("button", { name: /^Cancel the run/ });
    expect(go.getAttribute("style") ?? "").toMatch(/red/);
    const keep = within(dialog).getByRole("button", { name: "Keep it as it is" });
    expect(keep.getAttribute("style") ?? "").not.toMatch(/red/);
  });

  it("asks a forward move calmly: a neutral mark and consequence box, and a plain Cancel", async () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const dialog = await screen.findByRole("dialog");
    // The mark beside the title and the consequence line wear no warning tone.
    const tones = [...dialog.querySelectorAll("[data-tone]")].map((n) =>
      n.getAttribute("data-tone"),
    );
    expect(tones).toContain("calm");
    expect(tones).not.toContain("warn");
    expect(tones).not.toContain("bad");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Keep it as it is" })).toBeNull();
  });

  it('keeps the warning mark, the red tone and "Keep it" for a danger move alone', async () => {
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the run" }));
    const dialog = await screen.findByRole("dialog");
    const tones = [...dialog.querySelectorAll("[data-tone]")].map((n) =>
      n.getAttribute("data-tone"),
    );
    expect(tones).toContain("bad");
    expect(tones).not.toContain("calm");
    expect(within(dialog).getByRole("button", { name: "Keep it as it is" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("waits for a reason, and keeps the dialog open with the refusal in the service's words", async () => {
    refusal = "The run has slips already paid.";
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Cancel the run" }));
    const dialog = await screen.findByRole("dialog");
    const go = within(dialog).getByRole("button", { name: /^Cancel the run/ });
    expect(go.hasAttribute("disabled") || go.getAttribute("data-disabled") === "true").toBe(true);

    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: "Generated against the wrong structure" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Cancel the run/ }));
    expect(await within(dialog).findByText("Not done")).toBeTruthy();
    expect(within(dialog).getByText("The run has slips already paid.")).toBeTruthy();
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: /Try again/ })).toBeTruthy(),
    );
  });

  it("sends what a one-click action also writes with its call", async () => {
    const oneClick = {
      ...descriptor,
      actions: [
        {
          id: "apply",
          label: "Apply",
          verb: { path: () => "api/v1/people/record-change-requests/r1/apply" },
          touches: ["employee", "employee-tax"],
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={oneClick} row={{ id: "r1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls[0]).toMatchObject({
      path: "api/v1/people/record-change-requests/r1/apply",
      touches: ["employee", "employee-tax"],
    });
  });

  it("still says it was done when the move leaves the record with nothing to offer", async () => {
    const staged = {
      ...descriptor,
      lifecycle: { field: "status", states: ["processed", "posted"], terminal: ["posted"] },
      actions: [{ ...ACTIONS[0], from: ["processed"] }],
    } as unknown as AnyResourceDescriptor;
    function Harness() {
      const [row, setRow] = useState<Record<string, unknown>>({ id: "r1", status: "processed" });
      afterCall = () => act(() => setRow({ id: "r1", status: "posted" }));
      return <RecordActions descriptor={staged} row={row} />;
    }
    render(<Harness />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Post/ }));
    expect(await screen.findByRole("heading", { name: "Posted" })).toBeTruthy();
    expect(screen.getByText("The journal is written.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("RecordActions: what the dialog offers beyond the facts", () => {
  beforeEach(() => {
    calls.length = 0;
    refusal = null;
    failure = null;
    answer = null;
    afterCall = null;
  });

  const stock = (extra: Partial<RecordAction>): AnyResourceDescriptor =>
    ({
      ...descriptor,
      actions: [
        {
          id: "adjust",
          label: "Adjust stock",
          verb: { path: () => "api/v1/stock/s1/adjust" },
          fields: [
            { key: "qty", label: "New stock", kind: "number", required: true, defaultValue: 5 },
            { key: "unit", label: "Unit", kind: "text" },
          ],
          ...extra,
        },
      ],
    }) as unknown as AnyResourceDescriptor;

  it("hands a `run` what the dialog collected, the reason and the fields' values, with the row", async () => {
    const run = vi.fn(async () => {});
    const d = stock({ verb: undefined, run, reason: "required" });
    render(<RecordActions descriptor={d} row={{ id: "s1", unit: "box" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/New stock/), { target: { value: "9" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /reason/i }), {
      target: { value: "Counted" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Adjust stock/ }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run).toHaveBeenCalledWith(
      { id: "s1", unit: "box" },
      { reason: "Counted", values: expect.objectContaining({ qty: 9 }) },
    );
    expect(calls).toEqual([]);
  });

  it("reads the resource's lists again once a `run` has finished, as it does after a verb", async () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const d = stock({ verb: undefined, run: async () => {}, touches: ["stock-level"] });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <RecordActions descriptor={d} row={{ id: "s1", unit: "box" }} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Adjust stock/ }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      ["payroll-entry"],
      ["stock-level"],
    ]);
  });

  it("opens the form with the field's default and what the record gives, and sends them", async () => {
    const d = stock({ defaults: (row) => ({ unit: String(row.unit) }) });
    render(<RecordActions descriptor={d} row={{ id: "s1", unit: "box" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/New stock/) as HTMLInputElement).value).toBe("5");
    expect((within(dialog).getByLabelText(/Unit/) as HTMLInputElement).value).toBe("box");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Adjust stock/ }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ body: { qty: 5, unit: "box" } });
  });

  it("says a hint worked out from what is typed, and nothing while it has nothing to say", async () => {
    const d = stock({
      hint: (values, row) =>
        values.unit
          ? `Stock becomes ${String(values.qty)} ${String(values.unit)} (was ${String(row.on_hand)})`
          : undefined,
    });
    render(<RecordActions descriptor={d} row={{ id: "s1", on_hand: 12 }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("[data-verb-hint]")).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Unit/), { target: { value: "box" } });
    expect(await within(dialog).findByText("Stock becomes 5 box (was 12)")).toBeTruthy();
  });

  it("hands the record to check, and holds the run while it answers", async () => {
    const d = stock({
      check: (values, row) =>
        Number(values.qty) < Number(row.reserved) ? "Below what is reserved" : undefined,
    });
    render(<RecordActions descriptor={d} row={{ id: "s1", reserved: 8 }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog");
    // The opening 5 is below the 8 reserved.
    expect(within(dialog).getByText("Below what is reserved")).toBeTruthy();
    const go = within(dialog).getByRole("button", { name: /^Adjust stock/ });
    expect(go.hasAttribute("disabled") || go.getAttribute("data-disabled") === "true").toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/New stock/), { target: { value: "9" } });
    await waitFor(() => expect(within(dialog).queryByText("Below what is reserved")).toBeNull());
  });

  it("offers ready-made reasons as chips that fill the reason box", async () => {
    const d = {
      ...descriptor,
      actions: [
        {
          id: "refund",
          label: "Refund",
          verb: { path: () => "api/v1/orders/o1/refund" },
          reason: "required",
          reasons: ["Damaged in transit", "Wrong item"],
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={d} row={{ id: "o1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Refund" }));
    const dialog = await screen.findByRole("dialog");
    const go = () => within(dialog).getByRole("button", { name: /^Refund/ });
    expect(go().hasAttribute("disabled") || go().getAttribute("data-disabled") === "true").toBe(
      true,
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Wrong item" }));
    expect((within(dialog).getByLabelText(/Reason/) as HTMLTextAreaElement).value).toBe(
      "Wrong item",
    );
    fireEvent.click(go());
    await waitFor(() => expect(calls).toHaveLength(1));
  });

  it("draws no ready-made reasons for an action that asks for none", async () => {
    const d = stock({ reason: "optional" });
    render(<RecordActions descriptor={d} row={{ id: "s1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Adjust stock" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/Reason/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Wrong item" })).toBeNull();
  });

  it("hands a menu only the moves that ask to be in it, and runs one through the same dialog", async () => {
    const d = {
      ...descriptor,
      actions: [
        { id: "a", label: "Apply", role: "forward", verb: { path: () => "api/v1/x/a" } },
        {
          id: "b",
          label: "Put on hold",
          inMenu: true,
          verb: { path: () => "api/v1/x/b" },
          confirm: "It waits.",
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(
      <RecordActions
        descriptor={d}
        row={{ id: "r1" }}
        menu={(items) => (
          <ul>
            {items.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={i.start}>
                  menu:{i.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      />,
      { wrapper: wrap },
    );
    // The row's menu holds the one that named itself; no button of the other.
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "menu:Put on hold" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("It waits.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /^Put on hold/ }));
    await waitFor(() => expect(calls[0]).toMatchObject({ path: "api/v1/x/b" }));
  });

  it("still draws the menu when no move asks to be in it", () => {
    render(
      <RecordActions
        descriptor={descriptor}
        row={{ id: "r1" }}
        menu={(items) => <p>{items.length} in menu</p>}
      />,
      { wrapper: wrap },
    );
    expect(screen.getByText("0 in menu")).toBeTruthy();
  });
});

// A move the service cannot tell from a new one (`sendOnce`) is not offered again when its answer was lost.
describe("a move sent once", () => {
  beforeEach(() => {
    calls.length = 0;
    refusal = null;
    failure = null;
  });

  async function post(sendOnce: boolean, error: Error) {
    failure = error;
    const repeatable = {
      ...descriptor,
      actions: [{ ...ACTIONS[0], sendOnce }],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={repeatable} row={{ id: "r1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Post/ }));
    return dialog;
  }

  it.each([
    [0, "The server could not be reached."],
    [504, "Gateway timeout."],
  ])("offers no second try when the answer is lost (%i)", async (status, said) => {
    const dialog = await post(true, new ApiError(status, said));
    expect(await within(dialog).findByText("May have been done")).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Try again" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /^Post/ })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeTruthy();
  });

  it("offers the try again after a refusal", async () => {
    const dialog = await post(true, new ApiError(422, "Too much."));
    expect(await within(dialog).findByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("offers the try again for a move that may be repeated", async () => {
    const dialog = await post(false, new ApiError(0, "The server could not be reached."));
    expect(await within(dialog).findByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

// A move whose service honours `Idempotency-Key` (`idempotent`) sends one key per intended move.
describe("an idempotent move", () => {
  beforeEach(() => {
    calls.length = 0;
    refusal = null;
    failure = null;
    answer = null;
    afterCall = null;
  });

  let records = 0;
  /** Each test acts on a record of its own, since a key outlives the dialog. */
  function mount(more: Partial<RecordAction> = {}) {
    const id = `k${++records}`;
    const keyed = {
      ...descriptor,
      actions: [
        {
          id: "pay",
          label: "Pay",
          role: "forward",
          reason: "required",
          idempotent: true,
          verb: {
            path: () => `api/v1/x/${id}/pay`,
            body: (_row: unknown, input: { reason?: string }) => ({ reason: input.reason }),
          },
          done: "Recorded.",
          ...more,
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={keyed} row={{ id }} />, { wrapper: wrap });
  }

  async function open(reason: string) {
    fireEvent.click(screen.getByRole("button", { name: "Pay" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: reason } });
    return dialog;
  }

  const press = async (dialog: HTMLElement, name: RegExp, sent: number) => {
    fireEvent.click(within(dialog).getByRole("button", { name }));
    await waitFor(() => expect(calls).toHaveLength(sent));
  };

  const keyOf = (index: number) =>
    (calls[index]?.headers as Record<string, string> | undefined)?.["Idempotency-Key"];

  const close = async (dialog: HTMLElement) => {
    fireEvent.click(within(dialog).getByRole("button", { name: /^(Close|Keep it as it is)$/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  it("sends no key for a move that does not ask for one", async () => {
    mount({ idempotent: false });
    await press(await open("cash"), /^Pay/, 1);
    expect(calls[0]?.headers).toBeUndefined();
  });

  it("keeps the key while the first request is still running, and says to wait", async () => {
    failure = new ApiError(409, "raw", undefined, "idempotency_in_flight");
    mount({ sendOnce: true });
    const dialog = await open("cash");
    await press(dialog, /^Pay/, 1);
    expect(await within(dialog).findByText("Still being processed")).toBeTruthy();
    expect(
      within(dialog).getByText("Wait a moment, then try again. It will not be done twice."),
    ).toBeTruthy();
    await press(dialog, /^Try again/, 2);
    expect(keyOf(0)).toBeTruthy();
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it("keeps the key of a lost answer for the same body, also after the dialog is closed", async () => {
    failure = new ApiError(0, "The server could not be reached.");
    mount({ sendOnce: true });
    let dialog = await open("cash");
    await press(dialog, /^Pay/, 1);
    await within(dialog).findByText("May have been done");
    await close(dialog);
    failure = null;
    dialog = await open("cash");
    await press(dialog, /^Pay/, 2);
    expect(keyOf(0)).toBeTruthy();
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it("takes a new key once anything is edited", async () => {
    failure = new ApiError(504, "Gateway timeout.");
    mount();
    const dialog = await open("cash");
    await press(dialog, /^Pay/, 1);
    await within(dialog).findByRole("button", { name: "Try again" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "bank" } });
    await press(dialog, /^Try again/, 2);
    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it("takes a new key after a refusal", async () => {
    failure = new ApiError(422, "Too much.");
    mount();
    const dialog = await open("cash");
    await press(dialog, /^Pay/, 1);
    await press(dialog, /^Try again/, 2);
    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it("takes a new key for the next move once one is done", async () => {
    mount();
    let dialog = await open("cash");
    await press(dialog, /^Pay/, 1);
    await within(dialog).findByText("Recorded");
    await close(dialog);
    dialog = await open("cash");
    await press(dialog, /^Pay/, 2);
    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it("says in plain words that a key was used with other details", async () => {
    failure = new ApiError(422, "raw", undefined, "idempotency_key_reused");
    mount();
    const dialog = await open("cash");
    await press(dialog, /^Pay/, 1);
    expect(
      await within(dialog).findByText(
        "This was already sent with different details. Check the record before sending it again.",
      ),
    ).toBeTruthy();
  });

  it("says a repeated move was not done twice", async () => {
    mount();
    const dialog = await open("cash");
    answer = null;
    afterCall = () => (calls[0]?.onReplayed as (() => void) | undefined)?.();
    await press(dialog, /^Pay/, 1);
    expect(await within(dialog).findByText("This was already done")).toBeTruthy();
  });
});

// A product words a refusal it knows by its code (`refusal`).
describe("a move's own words for a refusal", () => {
  beforeEach(() => {
    calls.length = 0;
    refusal = null;
    afterCall = null;
  });

  async function post(error: Error) {
    failure = error;
    const worded = {
      ...descriptor,
      actions: [
        {
          ...ACTIONS[0],
          refusal: (code?: string) => (code === "held" ? "Someone else holds it." : undefined),
        },
      ],
    } as unknown as AnyResourceDescriptor;
    render(<RecordActions descriptor={worded} row={{ id: "r1" }} />, { wrapper: wrap });
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Post/ }));
    return dialog;
  }

  it("says its own words for a code it knows", async () => {
    const dialog = await post(new ApiError(409, "Conflict.", undefined, "held"));
    expect(await within(dialog).findByText("Someone else holds it.")).toBeTruthy();
    expect(within(dialog).queryByText("Conflict.")).toBeNull();
  });

  it("keeps the service's words for any other", async () => {
    const dialog = await post(new ApiError(409, "Conflict.", undefined, "other"));
    expect(await within(dialog).findByText("Conflict.")).toBeTruthy();
  });
});
