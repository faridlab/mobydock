import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AnyResourceDescriptor, FieldMeta } from "@/crud/types";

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

// Stubbed so these assertions are about what GlLink owns — which fields it renders,
// how it labels them, and which target it resolves each to — not about fetching.
vi.mock("./ReferenceValue", () => ({
  ReferenceValue: ({ resource, id }: { resource?: string; id?: unknown }) => (
    <span data-testid="ref">{`${resource ?? "unresolved"}:${id ?? "none"}`}</span>
  ),
}));

import { GlLink } from "./GlLink";

const rel = (name: string): FieldMeta => ({ name, kind: "relation", required: false });

const descriptor = {
  name: "expense",
  includes: [{ name: "journal", fk: "journal_id", resource: "journal", label: "name" }],
} as unknown as AnyResourceDescriptor;

function Harness({ fields, values }: { fields: FieldMeta[]; values?: Record<string, unknown> }) {
  const { control } = useForm({ values: values ?? {} });
  return (
    <GlLink
      control={control}
      bind={Object.fromEntries(fields.map((f) => [f.name, f.name]))}
      fields={fields}
      metas={Object.fromEntries(fields.map((f) => [f.name, f]))}
      descriptor={descriptor}
    />
  );
}

function renderGl(fields: FieldMeta[], values?: Record<string, unknown>) {
  return render(
    <MantineProvider>
      <Harness fields={fields} values={values} />
    </MantineProvider>,
  );
}

describe("GlLink", () => {
  it("renders one reference per declared field, in order", () => {
    // No fixed slots: PayrollEntry binds two different accounts plus a journal and
    // a post, which a three-slot contract could not express.
    renderGl(
      [rel("salary_expense_account_id"), rel("salary_payable_account_id"), rel("journal_id")],
      {
        salary_expense_account_id: "acc-1",
        salary_payable_account_id: "acc-2",
        journal_id: "jrn-1",
      },
    );
    const refs = screen.getAllByTestId("ref").map((n) => n.textContent);
    expect(refs).toHaveLength(3);
    expect(refs[2]).toBe("journal:jrn-1");
  });

  it("labels each reference from its field name", () => {
    renderGl([rel("accounting_post_id")], { accounting_post_id: "post-1" });
    expect(screen.getByText("Accounting post")).toBeDefined();
  });

  it("resolves a target declared in the entity's includes", () => {
    renderGl([rel("journal_id")], { journal_id: "jrn-1" });
    expect(screen.getByTestId("ref").textContent).toBe("journal:jrn-1");
  });

  it("reports an unresolvable target rather than guessing", () => {
    // `accounting_post_id` has no include and no registered resource in this test,
    // so the reference must degrade instead of linking somewhere wrong.
    renderGl([rel("accounting_post_id")], { accounting_post_id: "post-1" });
    expect(screen.getByTestId("ref").textContent).toBe("unresolved:post-1");
  });

  it("still renders a field whose value is empty", () => {
    // An unposted document has null links; the section should show the empty slots
    // rather than silently shrinking.
    renderGl([rel("journal_id"), rel("accounting_post_id")], {});
    expect(screen.getAllByTestId("ref")).toHaveLength(2);
  });

  it("renders nothing when the group declares no fields", () => {
    const { container } = renderGl([]);
    expect(container.querySelector("[data-testid='ref']")).toBeNull();
  });
});
