import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type VerbField, VerbInput } from "./VerbFields";

afterEach(cleanup);

describe("a file field with a size limit", () => {
  const field: VerbField = { key: "proof", label: "Proof", kind: "file", maxBytes: 1024 * 1024 };
  const pick = async (onChange: (v: unknown) => void, bytes: number) => {
    render(
      <MantineProvider env="test">
        <VerbInput field={field} value="" onChange={onChange} />
      </MantineProvider>,
    );
    const file = new File([new Uint8Array(bytes)], "big.pdf", { type: "application/pdf" });
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
        target: { files: [file] },
      });
    });
    return file;
  };

  it("says once, in MB, that a file is too big, and does not take it", async () => {
    const onChange = vi.fn();
    await pick(onChange, 2 * 1024 * 1024);
    expect(screen.getAllByText(/big\.pdf.*1 MB/)).toHaveLength(1);
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("takes a file within it as it is", async () => {
    const onChange = vi.fn();
    const file = await pick(onChange, 100);
    expect(onChange).toHaveBeenLastCalledWith(file);
  });
});
