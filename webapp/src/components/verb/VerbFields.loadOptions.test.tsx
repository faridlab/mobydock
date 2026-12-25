import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VerbInput } from "./VerbFields";

afterEach(cleanup);

const draw = (field: Parameters<typeof VerbInput>[0]["field"], onChange = vi.fn()) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <VerbInput field={field} value="" onChange={onChange} />
      </QueryClientProvider>
    </MantineProvider>,
  );

describe("a select whose choices are read when the form opens", () => {
  it("reads the choices and offers them", async () => {
    const loadOptions = vi.fn().mockResolvedValue([
      { value: "2026-11-26 09:00:00", label: "Kam 26 Nov, 09.00" },
      { value: "2026-11-26 13:00:00", label: "Kam 26 Nov, 13.00" },
    ]);
    const onChange = vi.fn();
    draw(
      { key: "slot", label: "Pickup slot", kind: "select", required: true, loadOptions },
      onChange,
    );
    const input = screen
      .getAllByLabelText(/Pickup slot/)
      .find((e) => e.tagName === "INPUT") as HTMLInputElement;
    await waitFor(() => expect((input as HTMLInputElement).disabled).toBe(false));
    expect(loadOptions).toHaveBeenCalledTimes(1);
    fireEvent.click(input);
    fireEvent.click(await screen.findByRole("option", { name: "Kam 26 Nov, 13.00", hidden: true }));
    expect(onChange).toHaveBeenCalledWith("2026-11-26 13:00:00");
  });

  it("says why when the choices cannot be read", async () => {
    draw({
      key: "slot",
      label: "Pickup slot",
      kind: "select",
      loadOptions: () => Promise.reject(new Error("The carrier did not answer")),
    });
    expect(await screen.findByText("The carrier did not answer")).toBeTruthy();
  });
});

describe("a choice drawn as cards", () => {
  it("shows each choice with the line that explains it, and picks one", () => {
    const onChange = vi.fn();
    draw(
      {
        key: "solution",
        label: "Solution",
        kind: "choice",
        required: true,
        options: [
          { value: "refund", label: "Refund", description: "Rp 40.000 back to the buyer" },
          { value: "replace", label: "Send a replacement" },
        ],
      },
      onChange,
    );
    expect(screen.getByText("Rp 40.000 back to the buyer")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Send a replacement/ }));
    expect(onChange).toHaveBeenCalledWith("replace");
  });
});
