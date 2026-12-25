import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileDrop } from "./FileDrop";

afterEach(cleanup);

const draw = (value: File | null, onChange = vi.fn(), error?: string) =>
  render(
    <MantineProvider>
      <FileDrop
        value={value}
        onChange={onChange}
        label="Catalog file"
        description="The sheet the marketplace gave you."
        extensions={[".xlsx"]}
        maxBytes={50 * 1024 * 1024}
        error={error}
      />
    </MantineProvider>,
  );

describe("a place to choose one file", () => {
  it("says what it takes before a file is chosen, never a blank well", () => {
    draw(null);
    expect(screen.getByText("Choose a file or drop it here")).toBeTruthy();
    expect(screen.getByText(".xlsx, up to 50 MB")).toBeTruthy();
    expect(document.querySelector("input[type=file]")?.getAttribute("accept")).toContain(".xlsx");
  });

  it("shows the chosen file by name and size, and can let it go", () => {
    const onChange = vi.fn();
    draw(new File(["x".repeat(2048)], "toko.xlsx"), onChange);
    expect(screen.getByText("toko.xlsx")).toBeTruthy();
    expect(screen.getByText("2 KB")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("says why a file was turned away", () => {
    draw(null, vi.fn(), "Choose the .xlsx file.");
    expect(screen.getByRole("alert").textContent).toBe("Choose the .xlsx file.");
  });
});
