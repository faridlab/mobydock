import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { getResource, registerResources } from "@/crud/registry";
import { generatedSources } from "@/test/fixtures";
import { CrudForm } from "./CrudForm";

const NOTE =
  "Only the days count for now, and only on some of the orders; read this sentence to its very end.";
const repository = {
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
};

beforeAll(() => {
  const built = buildResources(
    generatedSources(
      [
        {
          module: "fixture_support",
          entity: "Plan",
          schema: z.object({ id: z.string(), title: z.string().describe("Title") }),
          repository,
          service: { patch: vi.fn() },
        },
      ],
      new Map([
        ["plan", { fieldGroups: [{ title: "Terms", description: NOTE, fields: ["title"] }] }],
      ]),
    ),
  );
  registerResources(built.resources);
});

afterEach(cleanup);

describe("what a section of a record says under its title", () => {
  it("is shown whole, not cut to one line", () => {
    const descriptor = getResource("plan");
    if (!descriptor) throw new Error("no descriptor");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MantineProvider>
          <CrudForm
            descriptor={descriptor}
            mode="edit"
            inline
            compact
            initial={{ id: "p-1", title: "Net" }}
          />
        </MantineProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText(NOTE).getAttribute("data-truncate")).toBeNull();
  });
});
