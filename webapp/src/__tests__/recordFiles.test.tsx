import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CrudForm } from "@/crud/CrudForm";
import { RecordFilesField, type RecordFilesSpec } from "@/crud/recordFileInputs";
import type { AnyResourceDescriptor, CrudFieldInputProps } from "@/crud/types";
import {
  sweepLeftUploads,
  type UploadSessionHost,
  UploadSessionProvider,
  useUploadSessionHost,
} from "@/crud/uploadSession";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "@/lib/api/adapters/types";
import { album } from "@/test/fixtures";

// Each test walks a form through uploads, one wait after another; on a busy machine a step can pass the
// defaults. The limits are raised for this file only; a test that is really stuck still fails, later.
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

/** A backend that keeps files in memory, as `files` rows keyed by owner. */
function fakeFiles(opts: { reorder?: boolean; refuse?: string } = {}) {
  const rows: (RecordFile & { owner: string })[] = [];
  let seq = 0;
  const key = (o: RecordFileOwner) => `${o.table}/${o.id}/${o.directory}`;
  const adapter: RecordFilesAdapter = {
    list: vi.fn(async (_h, o: RecordFileOwner) =>
      rows.filter((r) => r.owner === key(o)).map(({ owner: _o, ...f }) => f),
    ),
    upload: vi.fn(async (_h, o: RecordFileOwner, file: File, order: number) => {
      if (opts.refuse) throw new Error(opts.refuse);
      const f = { id: `f${++seq}`, url: `https://cdn/${file.name}`, order };
      rows.push({ ...f, owner: key(o) });
      return f;
    }),
    remove: vi.fn(async (_h, f: RecordFile) => {
      const i = rows.findIndex((r) => r.id === f.id);
      if (i >= 0) rows.splice(i, 1);
    }),
    ...(opts.reorder ? { reorder: vi.fn(async () => undefined) } : {}),
  };
  return { adapter, rows };
}

const spec = (
  adapter: RecordFilesAdapter,
  extra: Partial<RecordFilesSpec> = {},
): RecordFilesSpec => ({
  table: "albums",
  directory: "albums/photo",
  keyField: "code",
  max: 3,
  resize: false,
  adapter,
  ...extra,
});

let hostRef: UploadSessionHost | null = null;

function Harness({
  files,
  recordId,
  final,
  initial,
  onSubmit = vi.fn(),
  extra,
}: {
  files: RecordFilesAdapter;
  recordId?: string;
  final?: boolean;
  initial?: Record<string, unknown>;
  onSubmit?: (v: Record<string, unknown>) => void;
  extra?: Partial<RecordFilesSpec>;
}) {
  const host = useUploadSessionHost({ recordId, final, adapter: files });
  hostRef = host;
  const Photos = (p: CrudFieldInputProps) => <RecordFilesField {...p} spec={spec(files, extra)} />;
  const descriptor = {
    ...album,
    fields: [{ field: "photos", input: Photos }],
  } as unknown as AnyResourceDescriptor;
  return (
    <UploadSessionProvider host={host}>
      <CrudForm
        descriptor={descriptor}
        mode={recordId ? "edit" : "create"}
        initial={initial}
        formId="f"
        onSubmit={onSubmit}
      />
      <button type="submit" form="f">
        Save
      </button>
    </UploadSessionProvider>
  );
}

const draw = (props: Parameters<typeof Harness>[0]) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <Harness {...props} />
      </QueryClientProvider>
    </MantineProvider>,
  );

const pick = async (...names: string[]) => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const list = names.map((n) => new File(["x"], n, { type: "image/jpeg" }));
  await act(async () => {
    fireEvent.change(input, { target: { files: list } });
  });
};

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  hostRef = null;
});

describe("a record's photos on a new record's form", () => {
  it("uploads each photo as it is picked, under a key it puts in the key field, each in a place of its own", async () => {
    const { adapter } = fakeFiles();
    const onSubmit = vi.fn();
    draw({ files: adapter, onSubmit });
    await pick("a.jpg", "b.jpg");
    await waitFor(() => expect(adapter.upload).toHaveBeenCalledTimes(2));

    const calls = vi.mocked(adapter.upload).mock.calls;
    const key = calls[0][1].id;
    expect(key).toMatch(/^[a-z0-9]{8}$/);
    expect(calls.map((c) => [c[1], c[3]])).toEqual([
      [{ table: "albums", id: key, directory: "albums/photo" }, 0],
      [{ table: "albums", id: key, directory: "albums/photo" }, 1],
    ]);
    expect(await screen.findByAltText("Photo 2")).toBeTruthy();
    expect(screen.getByText("Main")).toBeTruthy();
    expect(screen.getByText(/2 of 3 photos/)).toBeTruthy();

    // The key travels with the record, so the service can move the photos to it.
    fireEvent.change(screen.getByLabelText(/^title/i), { target: { value: "Spring" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ title: "Spring", code: key });
  });

  it("removes the photos it uploaded when the save is refused, and stops drawing them", async () => {
    const { adapter, rows } = fakeFiles();
    draw({ files: adapter });
    await pick("a.jpg");
    await screen.findByAltText("Photo 1");

    await act(async () => {
      await hostRef?.failed();
    });
    expect(adapter.remove).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(0);
    expect(screen.queryByAltText("Photo 1")).toBeNull();
  });

  it("keeps them once the save goes through, and removes them when the form is left unsaved", async () => {
    const kept = fakeFiles();
    const first = draw({ files: kept.adapter });
    await pick("a.jpg");
    await screen.findByAltText("Photo 1");
    act(() => hostRef?.saved());
    first.unmount();
    expect(kept.adapter.remove).not.toHaveBeenCalled();
    expect(kept.rows).toHaveLength(1);

    const left = fakeFiles();
    const second = draw({ files: left.adapter });
    await pick("a.jpg");
    await screen.findByAltText("Photo 1");
    second.unmount();
    await waitFor(() => expect(left.adapter.remove).toHaveBeenCalledTimes(1));
    expect(left.rows).toHaveLength(0);
  });

  it("removes what a closed tab left pending the next time a form opens", async () => {
    const { adapter } = fakeFiles();
    sessionStorage.setItem(
      "bb.pendingUploads",
      JSON.stringify([
        {
          file: { id: "old", url: "" },
          owner: { table: "albums", id: "k", directory: "albums/photo" },
        },
      ]),
    );
    await sweepLeftUploads(adapter);
    expect(adapter.remove).toHaveBeenCalledWith(
      expect.anything(),
      { id: "old", url: "" },
      { table: "albums", id: "k", directory: "albums/photo" },
    );
    expect(sessionStorage.getItem("bb.pendingUploads")).toBeNull();
  });

  it("says why a photo was refused, and adds none", async () => {
    const { adapter } = fakeFiles({ refuse: "A gallery can contain at most 5 active images." });
    draw({ files: adapter });
    await pick("a.jpg");
    expect(await screen.findByText(/at most 5 active images/)).toBeTruthy();
    expect(screen.queryByAltText("Photo 1")).toBeNull();
  });
});

describe("a saved record's photos", () => {
  it("reads them from the backend, removes one at once, and keeps uploads made in place", async () => {
    const { adapter, rows } = fakeFiles();
    rows.push(
      { id: "p1", url: "https://cdn/1.webp", order: 0, owner: "albums/rec-1/albums/photo" },
      { id: "p2", url: "https://cdn/2.webp", order: 1, owner: "albums/rec-1/albums/photo" },
    );
    const view = draw({
      files: adapter,
      recordId: "rec-1",
      final: true,
      initial: { id: "rec-1", title: "A" },
    });
    expect(await screen.findByAltText("Photo 2")).toBeTruthy();
    expect(adapter.list).toHaveBeenCalledWith(expect.anything(), {
      table: "albums",
      id: "rec-1",
      directory: "albums/photo",
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));
    await waitFor(() => expect(screen.queryByAltText("Photo 2")).toBeNull());
    expect(rows.map((r) => r.id)).toEqual(["p2"]);

    // The next photo takes the place the removed one left free, and stays when the screen is left.
    await pick("c.jpg");
    await screen.findByAltText("Photo 2");
    expect(vi.mocked(adapter.upload).mock.calls[0][3]).toBe(0);
    view.unmount();
    expect(rows.map((r) => r.id)).toEqual(["p2", "f1"]);
  });

  it("puts the photos in a new order through the backend, the first becoming the main one", async () => {
    const { adapter, rows } = fakeFiles({ reorder: true });
    rows.push(
      { id: "p1", url: "https://cdn/1.webp", order: 0, owner: "albums/rec-1/albums/photo" },
      { id: "p2", url: "https://cdn/2.webp", order: 1, owner: "albums/rec-1/albums/photo" },
    );
    draw({ files: adapter, recordId: "rec-1", final: true, initial: { id: "rec-1", title: "A" } });
    await screen.findByAltText("Photo 2");
    screen.getAllByRole("listitem").forEach((tile, i) => {
      const rect = {
        x: i * 120,
        y: 0,
        left: i * 120,
        top: 0,
        width: 112,
        height: 112,
        right: i * 120 + 112,
        bottom: 112,
      };
      tile.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
    });
    const first = screen
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-roledescription") === "sortable");
    if (!first) throw new Error("no sortable handle");
    first.focus();
    const beat = () => new Promise((r) => setTimeout(r, 0));
    await act(async () => {
      fireEvent.keyDown(first, { key: " ", code: "Space" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: "ArrowRight", code: "ArrowRight" });
      await beat();
    });
    await act(async () => {
      fireEvent.keyDown(document, { key: " ", code: "Space" });
      await beat();
    });
    await waitFor(() =>
      expect(adapter.reorder).toHaveBeenCalledWith(
        expect.anything(),
        { table: "albums", id: "rec-1", directory: "albums/photo" },
        ["p2", "p1"],
      ),
    );
  });

  it("offers no photos to a new record that has no key field to file them under", async () => {
    const { adapter } = fakeFiles();
    draw({ files: adapter, extra: { keyField: undefined } });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(input === null || input.disabled).toBe(true);
  });
});
