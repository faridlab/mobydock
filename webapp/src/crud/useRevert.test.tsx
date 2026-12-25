import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { AnyResourceDescriptor } from "./types";
import { UNDO_WINDOW_MS, type UndoEntry, useUndoJournal } from "./undoJournal";
import { type RevertOutcome, useRevert } from "./useRevert";

/**
 * The safety contract of an undo: it reads the record from the server, and it
 * writes the old value back ONLY while the field still holds what the edit set.
 *
 * The hour bounds how stale a remembered value may be; this check is what makes
 * applying it safe, so it is the part with tests.
 */

const RECORD_ID = "rec-1";

const entry: UndoEntry = {
  id: "e1",
  resource: "subdistrict",
  recordId: RECORD_ID,
  changes: { country_id: { before: "id-indonesia", after: "id-malaysia" } },
  at: Date.now(),
  owner: "u1@org-a",
};

const findById = vi.fn();
const patch = vi.fn();

/** Shaped like the generated pair: the entity says what may be empty, the patch
 *  schema says only what may be omitted. */
const ENTITY = z.object({
  id: z.string().uuid(),
  country_id: z.string().uuid(),
  note: z.string().nullish(),
});

const descriptor = {
  name: "subdistrict",
  label: { singular: "Subdistrict", plural: "Subdistricts" },
  schema: { create: ENTITY, update: ENTITY.partial(), entity: ENTITY },
  repository: () => ({ findById }),
  service: () => ({ patch }),
} as unknown as AnyResourceDescriptor;

function Harness({ onOutcome }: { onOutcome: (o: RevertOutcome) => void }) {
  const revert = useRevert(descriptor);
  return (
    <button
      type="button"
      onClick={async () => {
        onOutcome(await revert(entry));
      }}
    >
      revert
    </button>
  );
}

function run(onOutcome: (o: RevertOutcome) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Harness onOutcome={onOutcome} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "revert" }));
}

beforeEach(() => {
  findById.mockReset();
  patch.mockReset();
  patch.mockResolvedValue({});
  useUndoJournal.setState({ entries: [entry] });
});

describe("useRevert", () => {
  it("writes the previous value back when the field still holds what the edit set", async () => {
    findById.mockResolvedValue({ id: RECORD_ID, country_id: "id-malaysia", metadata: {} });
    const outcome = vi.fn();
    run(outcome);

    await waitFor(() => expect(outcome).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith(RECORD_ID, { country_id: "id-indonesia" });
    expect(outcome.mock.calls[0][0]).toEqual({ ok: true, fields: ["country_id"] });
    // Spent: the value it remembered is now the value the record has.
    expect(useUndoJournal.getState().entries).toHaveLength(0);
  });

  it("writes nothing when someone has changed the field since", async () => {
    findById.mockResolvedValue({
      id: RECORD_ID,
      country_id: "id-singapore",
      metadata: { updated_by: "iris", updated_at: "2026-08-27T10:00:00Z" },
    });
    const outcome = vi.fn();
    run(outcome);

    await waitFor(() => expect(outcome).toHaveBeenCalled());
    expect(patch).not.toHaveBeenCalled();
    expect(outcome.mock.calls[0][0]).toEqual({
      ok: false,
      reason: "moved",
      fields: ["country_id"],
      by: "iris",
      at: "2026-08-27T10:00:00Z",
    });
    // Kept, not spent: the person may still want it once they've read the refusal.
    expect(useUndoJournal.getState().entries).toHaveLength(1);
  });

  it("reads the record from the server, not from the cache on screen", async () => {
    // The cached copy is exactly the thing that might be out of date, and it is
    // what a revert must not trust.
    findById.mockResolvedValue({ id: RECORD_ID, country_id: "id-malaysia", metadata: {} });
    run(vi.fn());
    await waitFor(() => expect(findById).toHaveBeenCalledWith(RECORD_ID));
  });

  it("refuses an entry older than the window and drops it", async () => {
    const stale = { ...entry, at: Date.now() - UNDO_WINDOW_MS - 1 };
    useUndoJournal.setState({ entries: [stale] });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const outcome = vi.fn();
    function Old() {
      const revert = useRevert(descriptor);
      return (
        <button
          type="button"
          onClick={async () => {
            outcome(await revert(stale));
          }}
        >
          revert
        </button>
      );
    }
    render(
      <QueryClientProvider client={qc}>
        <Old />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "revert" }));

    await waitFor(() => expect(outcome).toHaveBeenCalled());
    expect(outcome.mock.calls[0][0]).toEqual({ ok: false, reason: "expired" });
    expect(findById).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(useUndoJournal.getState().entries).toHaveLength(0);
  });

  it("refuses to empty a required field, and drops an entry that never could", async () => {
    // Reachable only from an entry journalled before the rule that declines these
    // (`isRevertible`) — a record that was already missing a value it requires.
    const filled: UndoEntry = {
      ...entry,
      changes: { country_id: { before: null, after: "id-malaysia" } },
    };
    useUndoJournal.setState({ entries: [filled] });
    findById.mockResolvedValue({ id: RECORD_ID, country_id: "id-malaysia", metadata: {} });
    const outcome = vi.fn();
    function Filled() {
      const revert = useRevert(descriptor);
      return (
        <button
          type="button"
          onClick={async () => {
            outcome(await revert(filled));
          }}
        >
          revert
        </button>
      );
    }
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <Filled />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "revert" }));

    await waitFor(() => expect(outcome).toHaveBeenCalled());
    expect(outcome.mock.calls[0][0]).toEqual({
      ok: false,
      reason: "required",
      fields: ["country_id"],
    });
    expect(patch).not.toHaveBeenCalled();
    // An offer that can never be honoured does not stay on the record.
    expect(useUndoJournal.getState().entries).toHaveLength(0);
  });

  it("says so plainly when the record cannot be read", async () => {
    findById.mockRejectedValue(new Error("Not found"));
    const outcome = vi.fn();
    run(outcome);

    await waitFor(() => expect(outcome).toHaveBeenCalled());
    expect(outcome.mock.calls[0][0]).toEqual({
      ok: false,
      reason: "unreadable",
      message: "Not found",
    });
    expect(patch).not.toHaveBeenCalled();
  });
});
