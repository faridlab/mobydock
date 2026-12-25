import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor, CrudMoleculeProps } from "@/crud/types";
import { registerFixtureResources } from "@/test/fixtures";

registerFixtureResources();

beforeAll(() => {
  window.matchMedia = (q: string) =>
    ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
});

vi.mock("./ReferenceValue", async (orig) => ({
  ...(await orig<typeof import("./ReferenceValue")>()),
  ReferenceValue: ({ resource, id }: { resource?: string; id?: unknown }) => (
    <span data-testid="ref">{`${resource}:${id}`}</span>
  ),
}));

import { PolymorphicRef, resourceForKind } from "./PolymorphicRef";

const descriptor = { name: "t", includes: [] } as unknown as AnyResourceDescriptor;

function renderRef(bind: CrudMoleculeProps["bind"], values: Record<string, unknown>) {
  function H() {
    const { control } = useForm({ values });
    return (
      <PolymorphicRef
        control={control}
        bind={bind}
        fields={[]}
        metas={{}}
        descriptor={descriptor}
      />
    );
  }
  return render(
    <MantineProvider>
      <H />
    </MantineProvider>,
  );
}

describe("resourceForKind", () => {
  it("maps a discriminator straight onto a registered resource", () => {
    expect(resourceForKind("claim")).toBe("claim");
    expect(resourceForKind("offer")).toBe("offer");
  });

  it("normalises snake_case and casing", () => {
    expect(resourceForKind("stock_item")).toBe("stock-item");
    expect(resourceForKind("Ledger")).toBe("ledger");
  });

  it("recovers a document type named without its suffix", () => {
    // `invoice_kind` carries "sales"/"purchase", not the full resource name.
    expect(resourceForKind("sales")).toBe("sales-invoice");
    expect(resourceForKind("purchase")).toBe("purchase-invoice");
  });

  it("returns undefined rather than guessing", () => {
    for (const v of [undefined, null, "", "  ", "not_a_thing", 42]) {
      expect(resourceForKind(v), String(v)).toBeUndefined();
    }
  });
});

describe("PolymorphicRef", () => {
  it("links through when the discriminator resolves", () => {
    renderRef(
      { kind: "resource_type", id: "resource_id" },
      { resource_type: "claim", resource_id: "clm-1" },
    );
    expect(screen.getByTestId("ref").textContent).toBe("claim:clm-1");
    expect(screen.getByText("Claim")).toBeDefined();
  });

  it("handles the inverted invoice naming", () => {
    // `invoice_ref` is the ID and `invoice_kind` the discriminator.
    renderRef(
      { kind: "invoice_kind", id: "invoice_ref" },
      { invoice_kind: "sales", invoice_ref: "inv-9" },
    );
    expect(screen.getByTestId("ref").textContent).toBe("sales-invoice:inv-9");
  });

  it("shows the id without a link when the discriminator is unmapped", () => {
    renderRef(
      { kind: "source_type", id: "source_id" },
      { source_type: "some_engine_thing", source_id: "3f7a1c9e-1111-2222-3333-444455556666" },
    );
    expect(screen.queryByTestId("ref")).toBeNull();
    expect(screen.getByText("3f7a1c9e…")).toBeDefined();
  });

  it("shows the row's own reference text when one is bound", () => {
    renderRef(
      { kind: "source_type", id: "source_id", reference: "source_reference" },
      { source_type: "expense", source_id: "e1", source_reference: "EXP-2026-0007" },
    );
    expect(screen.getByText("EXP-2026-0007")).toBeDefined();
  });

  it("renders nothing when the pointer is unset", () => {
    // Most documents have no source; a lone dash would leave an empty titled section.
    const { container } = renderRef({ kind: "source_type", id: "source_id" }, {});
    expect(container.querySelector("[data-testid='ref']")).toBeNull();
    expect(container.textContent).not.toContain("—");
  });

  it("renders nothing without both a kind and an id", () => {
    // A half-bound pointer is not a pointer; show nothing rather than a dangling label.
    const { container } = renderRef({ kind: "source_type" }, { source_type: "expense" });
    expect(container.querySelector("[data-testid='ref']")).toBeNull();
    expect(screen.queryByText("Expense")).toBeNull();
  });
});
