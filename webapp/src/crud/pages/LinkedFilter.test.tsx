import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { FilterSpec } from "@/crud/types";
import { setLocale } from "@/lib/i18n";
import { res } from "@/test/fixtures";
import { LinkedFilter } from "./LinkedFilter";

const parcel = res({
  name: "parcel",
  fieldLabels: { id: { status: "Status" } },
  valueLabels: { id: { status: { expired: "Kedaluwarsa", failed: "Gagal" } } },
} as never);

const said = (filter: FilterSpec) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MantineProvider>
        <LinkedFilter descriptor={parcel} filter={filter} />
      </MantineProvider>
    </QueryClientProvider>,
  ).container.querySelector("[data-linked-filter]")?.textContent;

afterEach(async () => {
  cleanup();
  await setLocale("en");
});

describe("the line naming what a list was opened on", () => {
  it.each([
    [{ field: "status", op: "in", value: "expired" }, "Status: Kedaluwarsa"],
    [{ field: "status", op: "in", value: "failed,expired" }, "Status: Gagal atau Kedaluwarsa"],
    [{ field: "status", op: "ne", value: "expired" }, "Status bukan Kedaluwarsa"],
    [
      { field: "status", op: "notin", value: "failed,expired" },
      "Status bukan Gagal atau Kedaluwarsa",
    ],
    [{ field: "status", op: "isnull", value: "1" }, "Status kosong"],
    [{ field: "status", op: "isnotnull", value: "1" }, "Status tidak kosong"],
    [{ field: "status", op: "contain", value: "kirim" }, "Status berisi kirim"],
  ])("says %o in words", async (filter, words) => {
    await setLocale("id");
    expect(said(filter)).toBe(words);
  });
});
