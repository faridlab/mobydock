import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AuthProvider } from "@/auth/AuthProvider";
import { useToasts } from "@/components/toastStore";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { ApiError } from "@/lib/api/client";
import {
  fieldErrorsFromMessage,
  fieldErrorsFromViolations,
  type Violation,
} from "@/lib/api/fieldErrors";
import { setMenu } from "@/menu";
import { paths } from "@/paths";
import { buildRouter } from "@/router";

/**
 * What the create screen does with a refusal from the service.
 *
 * The service answers a body it cannot read with the deserializer's sentence and a 422, not with JSON, and
 * names the field only inside that sentence; it answers a write it refused for named rules with a list of
 * violations. The screen used to replace both with "Something went wrong". It now puts each reason on the
 * field it names, says what no field shows above the form, and stays on the form.
 *
 * The refusals are turned into an `ApiError` by the same functions the HTTP client uses, so the form sees
 * the shape it gets in production; only the transport behind the repository is replaced.
 */
const religionSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  tradition: z.string().optional(),
});

/** The service's own words for a body missing `name`. */
const REFUSAL =
  "Failed to deserialize the JSON body into the target type: missing field `name` at line 1 column 2";

/** A write refused for a whole-record rule, a field the form shows and a child row's field it does not. */
const VIOLATIONS: Violation[] = [
  { path: "", code: "unbalanced", message: "The entries do not balance" },
  {
    path: "name",
    code: "max_length",
    params: { max: 80 },
    message: "name must be at most 80 characters",
  },
  { path: "lines/3/amount", code: "non_negative", message: "amount must not be negative" },
];

const repository = {
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
};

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
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.scrollTo = () => {};

  const built = buildResources({
    schemas: {
      "/src/generated/people/domain/entity/Religion.schema.ts": {
        religionSchema,
        createReligionSchema: religionSchema.omit({ id: true }),
        updateReligionSchema: religionSchema.partial(),
      },
    },
    repositories: {
      "/src/generated/people/infrastructure/repository/ReligionRepositoryImpl.ts": {
        getReligionRepository: () => repository,
      },
    },
    apiClients: {},
    allSchemaPaths: ["/src/generated/people/domain/entity/Religion.schema.ts"],
    // The resource words one field of its own; the toast names a field by that word, not by its raw name.
    configs: new Map([["religion", { fieldLabels: { en: { tradition: "Faith group" } } }]]),
  });
  registerResources(built.resources);
  setMenu({
    apps: [
      {
        id: "people",
        name: "People",
        sections: [{ label: "Lists", items: [{ key: "religion", label: "Religions" }] }],
      },
    ],
  });
});

beforeEach(() => {
  const empty = {
    data: [],
    total: 0,
    page: 1,
    limit: 25,
    totalPages: 0,
    hasNext: false,
    hasPrev: false,
  };
  repository.findAll.mockReset().mockResolvedValue(empty);
  repository.findById.mockReset().mockResolvedValue(undefined);
  repository.count.mockReset().mockResolvedValue(0);
  repository.create.mockReset();
});

afterEach(() => {
  cleanup();
});

const ctx = { auth: { isAuthenticated: () => true, can: () => true } };

async function renderCreate() {
  const router = buildRouter(ctx);
  router.update({
    context: ctx,
    history: createMemoryHistory({ initialEntries: [paths.create("people", "religion")] }),
  });
  await router.load();
  render(
    <MantineProvider>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
          })
        }
      >
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </MantineProvider>,
  );
  // The route is lazy: its chunk loads on first visit, which takes more than waitFor's one-second default.
  await waitFor(() => expect(screen.getByLabelText("Name")).toBeTruthy(), { timeout: 20_000 });
  return router;
}

/** Fill the name and press Create, so the form reaches the repository and is refused there. */
async function submitRefused(error: ApiError) {
  repository.create.mockRejectedValue(error);
  const router = await renderCreate();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hindu" } });
  fireEvent.click(screen.getByRole("button", { name: /^Create / }));
  await waitFor(() => expect(repository.create).toHaveBeenCalled());
  return router;
}

describe("a refusal from the server", { timeout: 45_000 }, () => {
  it("lands on the field it names, and the form stays open", async () => {
    const router = await submitRefused(new ApiError(422, REFUSAL, fieldErrorsFromMessage(REFUSAL)));

    await waitFor(() => expect(screen.getByText("This field is required")).toBeTruthy(), {
      timeout: 4000,
    });
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(router.state.location.pathname).toBe(paths.create("people", "religion"));
  });

  it("says what no field shows: the whole-record rule, and a child row's field by name", async () => {
    const message = VIOLATIONS.map((v) => v.message).join("; ");
    await submitRefused(
      new ApiError(422, message, fieldErrorsFromViolations(VIOLATIONS) ?? undefined),
    );

    // On the field the form shows…
    await waitFor(
      () => expect(screen.getByText("This field must be at most 80 characters")).toBeTruthy(),
      { timeout: 4000 },
    );
    // …and above the form, what it has no field for.
    expect(await screen.findByText("The entries do not balance")).toBeTruthy();
    expect(screen.getByText("Amount (lines, row 4): This field must not be negative")).toBeTruthy();
  });

  it("names a refused field by its label in the toast, not by its raw name", async () => {
    useToasts.setState({ toasts: [] });
    const refused = [
      { path: "tradition", code: "max_length", params: { max: 80 }, message: "too long" },
    ];
    await submitRefused(new ApiError(422, "too long", fieldErrorsFromViolations(refused)));

    await waitFor(
      () =>
        expect(useToasts.getState().toasts.map((x) => x.text)).toContain(
          "The server could not accept faith group. Check the field marked below.",
        ),
      { timeout: 4000 },
    );
  });
});
