import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { BulkActionDialog } from "@/components/BulkActionDialog";
import type { AnyResourceDescriptor, BulkAction } from "@/crud/types";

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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const descriptor = {
  name: "crate",
  label: { singular: "Crate", plural: "Crates" },
  schema: { create: z.object({}), update: z.object({}), entity: z.object({ id: z.string() }) },
} as unknown as AnyResourceDescriptor;

const rows = [
  { id: "a", name: "Alpha", raw: { id: "a" } },
  { id: "b", name: "Beta", raw: { id: "b" } },
];

const move = (role: BulkAction["role"]): BulkAction => ({
  id: "move",
  label: "Move on",
  role,
  run: async () => {},
  confirm: "Each crate goes on to its next step.",
});

function open(role: BulkAction["role"]) {
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <BulkActionDialog
          descriptor={descriptor}
          action={move(role)}
          rows={rows}
          onClose={() => {}}
          onDone={() => {}}
        />
      </QueryClientProvider>
    </MantineProvider>,
  );
  return screen.findByRole("dialog");
}

const tonesOf = (dialog: HTMLElement) =>
  [...dialog.querySelectorAll("[data-tone]")].map((n) => n.getAttribute("data-tone"));

describe("BulkActionDialog tone follows the move's role", () => {
  it.each(["forward", "neutral", undefined] as const)(
    "asks a %s move calmly, with a plain Cancel",
    async (role) => {
      const dialog = await open(role);
      expect(tonesOf(dialog)).toContain("calm");
      expect(tonesOf(dialog)).not.toContain("warn");
      expect(tonesOf(dialog)).not.toContain("bad");
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
      expect(within(dialog).queryByRole("button", { name: "Keep it as it is" })).toBeNull();
      expect(within(dialog).getByText("Each crate goes on to its next step.")).toBeTruthy();
    },
  );

  it('keeps the red tone, the warning mark and "Keep it as it is" for a danger move', async () => {
    const dialog = await open("danger");
    expect(tonesOf(dialog)).toContain("bad");
    expect(tonesOf(dialog)).not.toContain("calm");
    expect(within(dialog).getByRole("button", { name: "Keep it as it is" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Cancel" })).toBeNull();
  });
});
