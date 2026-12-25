import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RequestedFile } from "./files";
import { RequestedFiles } from "./RequestedFiles";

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

afterEach(() => vi.restoreAllMocks());

const FUTURE = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
const PAST = new Date(Date.now() - 3600 * 1000).toISOString();

const ready: RequestedFile = {
  id: "a",
  status: "done",
  name: "copy.json",
  bytes: 4096,
  requestedAt: PAST,
  expiresAt: FUTURE,
};

function open(props: Partial<Parameters<typeof RequestedFiles>[0]> = {}) {
  const list = vi.fn(async () => [ready]);
  const request = vi.fn(async () => ({}));
  const download = vi.fn(async () => {});
  render(
    <MantineProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RequestedFiles
          queryKey={["crate", "1"]}
          list={list}
          request={request}
          download={download}
          title="Copy of the data"
          requestLabel="Make a copy"
          hint="Kept for 72 hours."
          noteLabel="Reason (optional)"
          {...props}
        />
      </QueryClientProvider>
    </MantineProvider>,
  );
  return { list, request, download };
}

describe("RequestedFiles", () => {
  it("shows a built file with its size, when it goes and a download", async () => {
    const { download } = open();
    expect(await screen.findByText(/Available until/)).toBeTruthy();
    expect(screen.getByText(/Ready · 4 KB/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(ready));
  });

  it("offers nothing to fetch once the file has gone", async () => {
    open({ list: async () => [{ ...ready, expiresAt: PAST }] });
    expect(await screen.findByText(/No longer available/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });

  it("asks with the note typed, and reads the list again", async () => {
    const { request, list } = open();
    await screen.findByText(/Ready/);
    fireEvent.change(screen.getByLabelText("Reason (optional)"), {
      target: { value: "Buyer asked" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Make a copy" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith("Buyer asked"));
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(1));
  });

  it("sends no note when none was typed", async () => {
    const { request } = open();
    await screen.findByText(/Ready/);
    fireEvent.click(screen.getByRole("button", { name: "Make a copy" }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(undefined));
  });

  it("says a file is being prepared and holds the request button meanwhile", async () => {
    open({
      list: async () => [{ id: "p", status: "pending", requestedAt: new Date().toISOString() }],
    });
    expect(await screen.findByText("Being prepared…")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Make a copy" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("says why a download failed", async () => {
    open({
      download: async () => {
        throw new Error("The file is gone");
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The file is gone");
  });
});
