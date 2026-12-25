import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { buildResources } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import { ApiError } from "@/lib/api/client";
import { fieldErrorsFromViolations } from "@/lib/api/fieldErrors";
import { generatedSources } from "@/test/fixtures";
import { RecordFormDialog } from "./RecordFormDialog";

/**
 * A record of a few fields made and changed in a dialog, on a neutral fixture: a saved snippet of text with a
 * title and a phrase. Only its repository and service are replaced, by mocks that record what they were asked.
 */
const snippetFields = z.object({
  id: z.string(),
  title: z.string().min(1).describe("Title"),
  phrase: z.string().min(1).describe("Phrase"),
});
const SNIPPET = { id: "s-1", title: "Thanks", phrase: "Thank you for your order." };
const repository = {
  findAll: vi.fn(),
  findById: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
};
const service = { patch: vi.fn() };

beforeAll(() => {
  const built = buildResources(
    generatedSources(
      [
        {
          module: "fixture_support",
          entity: "Snippet",
          schema: snippetFields,
          repository,
          service,
        },
      ],
      new Map([
        [
          "snippet",
          // One untitled section: the dialog's title names the record, so the form adds no heading.
          {
            formIn: "dialog",
            fieldGroups: [{ title: "", fields: ["title", "phrase"] }],
            // One field the form does not show, worded by the resource.
            fieldLabels: { en: { channel: "Sent through" } },
          },
        ],
      ]),
    ),
  );
  registerResources(built.resources);
});

beforeEach(() => {
  repository.findById.mockReset().mockResolvedValue({ ...SNIPPET });
  repository.create.mockReset().mockImplementation(async (body) => ({ id: "s-2", ...body }));
  service.patch.mockReset().mockImplementation(async (id, body) => ({ ...SNIPPET, id, ...body }));
});

afterEach(cleanup);

const show = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>{node}</MantineProvider>
    </QueryClientProvider>,
  );

describe("a record in a dialog", () => {
  it("reads where its form opens from the resource's config", async () => {
    const { getResource } = await import("@/crud/registry");
    expect(getResource("snippet")?.formIn).toBe("dialog");
  });

  it("creates a record from the generic form and hands back what the service answered", async () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    show(<RecordFormDialog resource="snippet" opened onClose={onClose} onSaved={onSaved} />);

    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("[data-section]")).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), {
      target: { value: "Shipping" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /Phrase/ }), {
      target: { value: "We ship every weekday." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Add snippet/i }));

    await waitFor(() => expect(repository.create).toHaveBeenCalledTimes(1));
    expect(repository.create.mock.calls[0][0]).toMatchObject({
      title: "Shipping",
      phrase: "We ship every weekday.",
    });
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "s-2" })),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("changes a record by sending only the fields that were edited", async () => {
    const onClose = vi.fn();
    show(<RecordFormDialog resource="snippet" id="s-1" opened onClose={onClose} />);

    const title = await screen.findByRole("textbox", { name: /Title/ });
    await waitFor(() => expect((title as HTMLInputElement).value).toBe("Thanks"));
    fireEvent.change(title, { target: { value: "Thank you" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(service.patch).toHaveBeenCalledTimes(1));
    expect(service.patch).toHaveBeenCalledWith("s-1", { title: "Thank you" });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it("names what no field shows by its field's label, not its raw name", async () => {
    repository.create.mockRejectedValue(
      new ApiError(
        422,
        "refused",
        fieldErrorsFromViolations([
          { path: "channel", code: "not_allowed", message: "is not available" },
          { path: "shortcut", code: "shortcut_in_use", message: "is already used" },
          { path: "", code: "unbalanced", message: "The snippet cannot be saved as it is" },
        ]),
      ),
    );
    show(<RecordFormDialog resource="snippet" opened onClose={() => {}} />);

    await screen.findByRole("dialog");
    fireEvent.change(screen.getByRole("textbox", { name: /Title/ }), { target: { value: "Hi" } });
    fireEvent.change(screen.getByRole("textbox", { name: /Phrase/ }), {
      target: { value: "Hello." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Add snippet/i }));

    // A field the resource worded, a field it did not word (from its name), and a whole-record rule.
    expect(await screen.findByText("Sent through: is not available")).toBeTruthy();
    expect(screen.getByText("Shortcut: is already used")).toBeTruthy();
    expect(screen.getByText("The snippet cannot be saved as it is")).toBeTruthy();
    expect(screen.queryByText("is not available")).toBeNull();
  });

  it("renders nothing while closed", () => {
    show(<RecordFormDialog resource="snippet" opened={false} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
