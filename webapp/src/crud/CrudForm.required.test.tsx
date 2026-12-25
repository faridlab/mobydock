import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { shelf } from "@/test/fixtures";
import { CrudForm } from "./CrudForm";
import type { AnyResourceDescriptor } from "./types";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const draw = (onSubmit = vi.fn()) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <CrudForm
          descriptor={shelf as unknown as AnyResourceDescriptor}
          mode="create"
          onSubmit={onSubmit}
          formId="f"
        />
        <button type="submit" form="f">
          Save
        </button>
      </QueryClientProvider>
    </MantineProvider>,
  );

describe("a form's required field", () => {
  it("says nothing before the person has been at it", () => {
    draw();
    expect(screen.queryByText(/required/i)).toBeNull();
    expect(screen.queryByText(/wajib/i)).toBeNull();
  });

  it("says it is required once it was left empty, in the language of the screen", async () => {
    setLocale("id");
    draw();
    const name = screen.getByRole("textbox", { name: /Name/ });
    fireEvent.focus(name);
    fireEvent.blur(name);
    expect(await screen.findByText("Kolom ini wajib diisi")).toBeTruthy();
    expect(screen.queryByText(/required/i)).toBeNull();
  });

  it("says it when a save is tried with the field empty, and does not send", async () => {
    const onSubmit = vi.fn();
    draw(onSubmit);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(await screen.findByText("This field is required")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
