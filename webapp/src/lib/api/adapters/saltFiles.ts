import type { KyInstance } from "ky";
import type { RecordFile, RecordFileOwner, RecordFilesAdapter } from "./types";

/**
 * Files linked to a record on a salt-laravel API, through salt-laravel-file's own collection: each file is a row of
 * `files` naming its owner by `foreign_table` and `foreign_id`, under a `directory`, with its place in `order`.
 *
 * - `list`: `GET /api/v1/files?foreign_table=…&foreign_id=…&directory=…`.
 * - `upload`: `POST /api/v1/files` as multipart (`file`, `directory`, `foreign_table`, `foreign_id`,
 *   `type` (`image`, or the owner's `kind`), `order`). Saving a file with the record itself (salt's `Fileable` fields in the record's own
 *   request) is not used: on an update it replaces a stored file of the same directory rather than adding one.
 * - `remove`: `DELETE /api/v1/files/{id}/delete`, which removes the row and the stored file. The plain
 *   `DELETE /files/{id}` only hides the row and leaves the file behind.
 * - `reorder`: salt has no route for it. A service that adds one names it with `setSaltFilesReorder`; without it
 *   the inputs offer no way to move a file.
 */

type Row = {
  id?: unknown;
  fullpath?: unknown;
  filename?: unknown;
  order?: unknown;
  foreign_id?: unknown;
  directory?: unknown;
};

export function saltFileOf(row: Row): RecordFile {
  const order = row.order === null || row.order === undefined ? null : Number(row.order);
  return {
    id: String(row.id ?? ""),
    url: String(row.fullpath ?? ""),
    ...(row.filename ? { name: String(row.filename) } : {}),
    order: Number.isFinite(order) ? order : null,
  };
}

type Reorder = NonNullable<RecordFilesAdapter["reorder"]>;
let reorder: Reorder | undefined;

/** Names the service's own way to put an owner's files in order; `undefined` takes it away again. */
export function setSaltFilesReorder(fn: Reorder | undefined): void {
  reorder = fn;
}

const byOrder = (a: RecordFile, b: RecordFile) =>
  (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);

export const saltFiles: RecordFilesAdapter = {
  async list(http: KyInstance, owner: RecordFileOwner) {
    const params = new URLSearchParams({
      foreign_table: owner.table,
      foreign_id: owner.id,
      directory: owner.directory,
      limit: "100",
    });
    const body = (await http.get("api/v1/files", { searchParams: params }).json()) as {
      data?: Row[];
    };
    // The service sorts by `order` already; sorting again keeps a backend that does not in the same order.
    return (body.data ?? [])
      .filter((r) => r.directory === undefined || r.directory === owner.directory)
      .map(saltFileOf)
      .sort(byOrder);
  },

  async upload(http: KyInstance, owner: RecordFileOwner, file: File, order: number) {
    const form = new FormData();
    form.append("file", file);
    form.append("directory", owner.directory);
    form.append("foreign_table", owner.table);
    form.append("foreign_id", owner.id);
    form.append("type", owner.kind ?? "image");
    form.append("order", String(order));
    const body = (await http.post("api/v1/files", { body: form }).json()) as { data?: Row };
    return saltFileOf(body.data ?? {});
  },

  async remove(http: KyInstance, file: RecordFile) {
    await http.delete(`api/v1/files/${encodeURIComponent(file.id)}/delete`);
  },

  get reorder() {
    return reorder;
  },
};
