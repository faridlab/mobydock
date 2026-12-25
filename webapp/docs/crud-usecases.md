# CRUD Endpoint Pattern & Use-Cases

Every resource registered through `BackboneCrudHandler` gets the **same set of REST endpoints**.
This is a _pattern_ — substitute `{resource}` with the resource's base path (e.g. `/accounts`,
`/products`, `/categories`). You don't define these routes per resource; the handler generates all of
them from one registration.

```rust
// Registers the full pattern below for the "/accounts" base path
BackboneCrudHandler::<Service, Entity, CreateDto, UpdateDto, ResponseDto>::routes(
    service,
    "/accounts",
);
```

> **Source of truth:** [`backbone-core/src/http.rs`](../../../modules/backbone-framework/backbone-core/src/http.rs)
> (route registration `routes()` / `read_routes()` / `write_routes()`, lines ~551–789; handlers ~790–1090).
> Upstream crate — read-only here; fix upstream and re-sync to change behavior.

---

## The pattern (21 endpoints per resource)

### Read

| Method | Path                     | Purpose                                                                                         |
| ------ | ------------------------ | ----------------------------------------------------------------------------------------------- |
| `GET`  | `{resource}`             | List active records — supports filter / search / sort / pagination (see [search.md](search.md)) |
| `GET`  | `{resource}/:id`         | Get one active record by id                                                                     |
| `GET`  | `{resource}/count`       | Count active (non-deleted) records                                                              |
| `GET`  | `{resource}/trash`       | List soft-deleted records (paginated, filterable)                                               |
| `GET`  | `{resource}/:id/deleted` | Get one soft-deleted record by id                                                               |
| `GET`  | `{resource}/trash/count` | Count records in trash                                                                          |

### Write

| Method   | Path                      | Purpose                                                         |
| -------- | ------------------------- | --------------------------------------------------------------- |
| `POST`   | `{resource}`              | Create one record                                               |
| `POST`   | `{resource}/bulk`         | Bulk create (array of CreateDto)                                |
| `POST`   | `{resource}/upsert`       | Create-or-update one record                                     |
| `PUT`    | `{resource}/bulk`         | **Batch full update** (array of `{ id, …fields }`)              |
| `PATCH`  | `{resource}/bulk`         | **Batch partial update** (shared patch or per-id patches)       |
| `POST`   | `{resource}/delete/bulk`  | **Batch soft delete** by ids                                    |
| `POST`   | `{resource}/restore/bulk` | **Batch restore** by ids                                        |
| `POST`   | `{resource}/restore/all`  | **Restore all** soft-deleted records                            |
| `DELETE` | `{resource}/trash/bulk`   | **Batch hard delete** by ids (permanent)                        |
| `PUT`    | `{resource}/:id`          | Full update (replace all fields)                                |
| `PATCH`  | `{resource}/:id`          | Partial update (JSON merge)                                     |
| `DELETE` | `{resource}/:id`          | **Soft delete** one record (moves to trash)                     |
| `POST`   | `{resource}/:id/restore`  | **Restore** one soft-deleted record                             |
| `DELETE` | `{resource}/trash/:id`    | **Hard delete** one record from trash (permanent)               |
| `DELETE` | `{resource}/empty`        | **Empty trash** — permanently delete _all_ soft-deleted records |

> Route ordering matters in Axum: specific segments (`/trash`, `/count`, `/bulk`, `/empty`,
> `/delete/bulk`, `/restore/bulk`, `/restore/all`, `/trash/bulk`) are registered before `/:id`
> so they aren't swallowed by the id param. The handler does this correctly.
>
> **Batch size cap:** every multi-id / multi-item batch endpoint rejects payloads larger than
> `MAX_BATCH_SIZE` (**1000**) with `400 Bad Request`
> ([`service.rs:680`](../../../modules/backbone-framework/backbone-core/src/service.rs#L680)).

---

## Requested use-cases → endpoint mapping

| Use-case                       | Endpoint                       | Status                              |
| ------------------------------ | ------------------------------ | ----------------------------------- |
| **Restore specific id**        | `POST {resource}/:id/restore`  | ✅ Available                        |
| **Restore multiple ids**       | `POST {resource}/restore/bulk` | ✅ Available                        |
| **Restore all deleted**        | `POST {resource}/restore/all`  | ✅ Available                        |
| **Delete specific id** (soft)  | `DELETE {resource}/:id`        | ✅ Available                        |
| **Delete multiple ids** (soft) | `POST {resource}/delete/bulk`  | ✅ Available                        |
| **Hard delete multiple ids**   | `DELETE {resource}/trash/bulk` | ✅ Available                        |
| **Hard delete all deleted**    | `DELETE {resource}/empty`      | ✅ Available (empties entire trash) |
| **Update multiple ids** (full) | `PUT {resource}/bulk`          | ✅ Available                        |
| **Patch multiple ids**         | `PATCH {resource}/bulk`        | ✅ Available (shared or per-id)     |

### What exists out of the box

- Single soft delete, single restore, single hard delete
- **Batch** soft delete / restore / hard delete by ids
- **Restore-all** (un-trash everything) and **empty trash** (hard-delete everything)
- **Batch** full update (`PUT …/bulk`) and partial update (`PATCH …/bulk`)
- List / count both active and trashed records
- Bulk **create** (`POST {resource}/bulk`)

All batch operations are provided by the generic `BackboneCrudHandler` — no custom endpoint or
per-resource wiring is required. They are default trait methods on the CRUD service
([`http.rs:428–504`](../../../modules/backbone-framework/backbone-core/src/http.rs#L428-L504));
a module may override any of them (e.g. to wrap the whole batch in a single transaction) without
changing the route surface.

---

## Soft-delete lifecycle

```
            POST {resource}                         DELETE {resource}/:id
   (none) ───────────────────▶  ACTIVE  ───────────────────────────────▶  TRASHED
                                  ▲                                          │
                                  │   POST {resource}/:id/restore           │
                                  └──────────────────────────────────────────┘
                                                                             │ DELETE {resource}/trash/:id
                                                                             │ DELETE {resource}/empty
                                                                             ▼
                                                                          GONE (hard deleted)
```

- Each transition also has a **batch** form: `POST …/delete/bulk` (→ TRASHED),
  `POST …/restore/bulk` and `POST …/restore/all` (→ ACTIVE), `DELETE …/trash/bulk` (→ GONE).
- `DELETE {resource}/:id` is **non-destructive** — the row stays in the DB, marked deleted, and is
  visible via `{resource}/trash`.
- Hard delete (`/trash/:id`, `/trash/bulk`, or `/empty`) is **permanent** — data is removed.
- Active list/get endpoints never return trashed rows; trashed rows are only visible via the
  `/trash` and `/:id/deleted` endpoints.

---

## Pagination

List endpoints (`GET {resource}` and `GET {resource}/trash`) use classic **offset-based
pagination** backed by PostgreSQL `LIMIT` / `OFFSET`. There is **no cursor/keyset pagination**.

**Source:** [`backbone-orm/src/repository.rs`](../../../modules/backbone-framework/backbone-orm/src/repository.rs#L239-L282).

### How it works

1. The request's `page` + `per_page` are converted to SQL bounds
   ([repository.rs:45-50](../../../modules/backbone-framework/backbone-orm/src/repository.rs#L45-L50)):

   ```
   offset = (page - 1) * per_page      // page is clamped to >= 1
   limit  = per_page
   ```
2. Two queries run per list call:

   ```sql
   -- total count (drives total_pages)
   SELECT COUNT(*) FROM <table> <where>;
   -- page of data
   SELECT * FROM <table> <where> <order by> LIMIT <per_page> OFFSET <offset>;
   ```
3. `total_pages = ceil(total / per_page)`
   ([repository.rs:103](../../../modules/backbone-framework/backbone-orm/src/repository.rs#L103)).

### Query parameters

| Parameter                           | Meaning                                             |
| ----------------------------------- | --------------------------------------------------- |
| `page=<n>`                          | 1-based page number (values `< 1` are clamped to 1) |
| `pagesize` / `perpage` / `per_page` | Items per page (sets `LIMIT`)                       |
| `limit=<n>`                         | Max rows (alternative to `pagesize`)                |
| `offset=<n>`                        | Rows to skip (alternative to `page`)                |

Use either `page` + `pagesize` **or** `limit` + `offset`. See [search.md](search.md#4-pagination)
for the full parsing rules. Response carries `meta.total`, `meta.page`, `meta.limit`,
`meta.total_pages` (see envelope below).

### Trade-offs to know

- **`LIMIT`/`OFFSET` are interpolated as integers, not bound params**
  ([repository.rs:263](../../../modules/backbone-framework/backbone-orm/src/repository.rs#L263)) —
  safe because they're parsed as `u32` upstream, not passed as raw strings.
- **Deep pages get slower** — Postgres still scans and discards every `OFFSET` row before returning
  the page. Large offsets = more work.
- **Rows can shift between pages** if data is inserted/deleted mid-pagination (inherent to
  offset pagination). Fine for admin/CRUD listing; for very large or fast-changing datasets a
  keyset/cursor approach would be better — but that isn't implemented here today.
- **Two round-trips per list** (count + data). The count runs the same `WHERE` for an accurate total.

---

## Request / response shapes

**Input** — `JsonOrForm<T>` accepts both `application/json` and form-encoded bodies:

- Create: `CreateDto` · Bulk create: `Vec<CreateDto>` · Update: `UpdateDto` · Partial: field map · Upsert: `CreateDto`

**Batch input shapes:**

```jsonc
// POST {resource}/delete/bulk · POST {resource}/restore/bulk · DELETE {resource}/trash/bulk
{ "ids": ["id1", "id2", "id3"] }

// PUT {resource}/bulk  — array; each item is the id plus the full DTO fields (flattened)
[ { "id": "id1", "name": "…", "status": "active" }, { "id": "id2", "name": "…", "status": "active" } ]

// PATCH {resource}/bulk  — shared form: same change applied to every id
{ "ids": ["id1", "id2"], "patch": { "status": "archived" } }

// PATCH {resource}/bulk  — per-id form: a distinct patch per id (shape is auto-detected)
{ "items": [ { "id": "id1", "patch": { "status": "archived" } }, { "id": "id2", "patch": { "name": "…" } } ] }

// POST {resource}/restore/all  — no body
```

**Output** — wrapped in a standard envelope:

```jsonc
// single / mutation
{ "success": true, "data": { /* ResponseDto */ }, "message": null, "error": null }

// list (paginated)
{
  "success": true,
  "data": [ /* ResponseDto[] */ ],
  "meta": { "total": 0, "page": 1, "limit": 20, "total_pages": 0 }
}

// bulk create · batch restore · batch full/partial update (return the affected rows)
{ "items": [ /* ResponseDto[] */ ], "total": 0, "failed": 0, "errors": [] }

// batch soft delete   → { "success": true, "data": { "soft_deleted": 3 }, "message": "Soft-deleted 3 item(s)" }
// batch hard delete   → { "success": true, "data": { "permanently_deleted": 3 }, "message": "Permanently deleted 3 item(s)" }
// restore all         → { "success": true, "data": { "restored": 7 }, "message": "Restored 7 item(s) from trash" }
```

> A batch exceeding `MAX_BATCH_SIZE` (1000) is rejected with `400 Bad Request` before any row is touched.
> `PATCH {resource}/bulk` normalizes camelCase field keys to snake_case, mirroring `PATCH {resource}/:id`.

List endpoints accept the full query grammar documented in [search.md](search.md)
(filter operators, `search`, `sort`/`orderby`, `page`/`pagesize`).

---

## Worked examples (using `/accounts`)

```http
GET    /accounts?status=active&sort=-created_at&page=1&pagesize=20   # list active
GET    /accounts/42                                                  # get one
GET    /accounts/count                                               # active count
POST   /accounts                                                     # create
POST   /accounts/bulk                                                # bulk create
POST   /accounts/upsert                                              # create-or-update
PUT    /accounts/42                                                  # full update
PATCH  /accounts/42                                                  # partial update
DELETE /accounts/42                                                  # soft delete → trash

PUT    /accounts/bulk                                                # batch full update
PATCH  /accounts/bulk                                                # batch partial update
POST   /accounts/delete/bulk                                         # batch soft delete by ids

GET    /accounts/trash?page=1&pagesize=20                           # list trashed
GET    /accounts/trash/count                                         # trash count
GET    /accounts/42/deleted                                          # get one trashed
POST   /accounts/42/restore                                          # restore one
POST   /accounts/restore/bulk                                        # batch restore by ids
POST   /accounts/restore/all                                         # restore ALL trashed
DELETE /accounts/trash/42                                            # hard delete one
DELETE /accounts/trash/bulk                                          # batch hard delete by ids
DELETE /accounts/empty                                               # hard delete ALL trashed
```

---

## Batch operations reference

All batch endpoints below are now provided by the generic `BackboneCrudHandler` — no custom code.

| Use-case                            | Endpoint                       | Body                                                         | Returns                        |
| ----------------------------------- | ------------------------------ | ------------------------------------------------------------ | ------------------------------ |
| Restore multiple ids                | `POST {resource}/restore/bulk` | `{ "ids": [..] }`                                            | `{ items, total, … }`          |
| Restore all deleted                 | `POST {resource}/restore/all`  | —                                                            | `{ "restored": n }`            |
| Delete multiple ids (soft)          | `POST {resource}/delete/bulk`  | `{ "ids": [..] }`                                            | `{ "soft_deleted": n }`        |
| Hard delete multiple ids            | `DELETE {resource}/trash/bulk` | `{ "ids": [..] }`                                            | `{ "permanently_deleted": n }` |
| Patch multiple ids (same change)    | `PATCH {resource}/bulk`        | `{ "ids": [..], "patch": { /* fields */ } }`                 | `{ items, total, … }`          |
| Patch multiple ids (per-id changes) | `PATCH {resource}/bulk`        | `{ "items": [ { "id": "..", "patch": { /* fields */ } } ] }` | `{ items, total, … }`          |
| Full update multiple ids            | `PUT {resource}/bulk`          | `[ { "id": "..", /* full DTO */ } ]`                         | `{ items, total, … }`          |

Notes:

- Every batch request is capped at `MAX_BATCH_SIZE` (**1000**); larger payloads return `400`.
- `DELETE {resource}/empty` covers "hard delete all deleted"; `POST {resource}/restore/all` covers "restore all deleted".
- The default trait implementations apply each operation per-id in a loop. A module can override
  `bulk_soft_delete` / `bulk_restore` / `bulk_permanent_delete` / `restore_all` / `bulk_update` /
  `bulk_partial_update` to make the whole batch a single transaction without touching the routes.
