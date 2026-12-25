# Reference: CRUD hooks

All in `src/crud/hooks.ts` — TanStack Query composed over the generated ports. UI uses these; it
never touches `ky` or builds URLs. `{resource}` = the entity's collection path. Every mutation
invalidates `crudKeys(d.name).all` on success.

## Queries

| Hook                                | Returns                | Calls                                                                         | HTTP                 |
| ----------------------------------- | ---------------------- | ----------------------------------------------------------------------------- | -------------------- |
| `useResourceList(d, params, opts?)` | `PaginatedResponse<T>` | `repository.findAll(query, wire)` (or `service.getDeleted` if `opts.trashed`) | `GET {resource}?…`   |
| `useResourceItem(d, id?)`           | `T`                    | `repository.findById(id)`                                                     | `GET {resource}/:id` |

`params`: `{ page, pageSize, sort?, search?, filters? }`. `useResourceList` builds the wire query
(`field[op]=value`, `field[orderby]=dir`, `?include=`, `?fields=`) — see
[data-and-transport](../guides/data-and-transport.md#wire-query-syntax-summary).

## Single-record mutations

| Hook                   | Calls                         | HTTP                       | Used by                      |
| ---------------------- | ----------------------------- | -------------------------- | ---------------------------- |
| `useResourceCreate(d)` | `repository.create(body)`     | `POST {resource}`          | create form                  |
| `useResourceUpdate(d)` | `repository.update(id, body)` | **`PUT {resource}/:id`**   | edit form (full object)      |
| `useResourcePatch(d)`  | `service.patch(id, body)`     | **`PATCH {resource}/:id`** | inline cell edit (one field) |
| `useResourceDelete(d)` | `repository.delete(id)`       | `DELETE {resource}/:id`    | row delete                   |

[PUT vs PATCH](../guides/data-and-transport.md#put-vs-patch): the form replaces the whole object;
inline editing patches one field.

## Batch & soft-delete (require `descriptor.service`)

| Hook                                 | Calls                               | HTTP                           |
| ------------------------------------ | ----------------------------------- | ------------------------------ |
| `useResourceBatchDelete(d)`          | `service.bulkDelete(ids)`           | `POST {resource}/delete/bulk`  |
| `useResourceBatchPatch(d)`           | `service.bulkPatch({ ids, patch })` | `PATCH {resource}/bulk`        |
| `useResourceRestore(d)`              | `service.restore(id)`               | `POST {resource}/:id/restore`  |
| `useResourcePermanentDelete(d)`      | `service.permanentDelete(id)`       | `DELETE {resource}/trash/:id`  |
| `useResourceBatchRestore(d)`         | `service.bulkRestore(ids)`          | `POST {resource}/restore/bulk` |
| `useResourceBatchPermanentDelete(d)` | `service.bulkPermanentDelete(ids)`  | `DELETE {resource}/trash/bulk` |
| `useResourceRestoreAll(d)`           | `service.restoreAll()`              | `POST {resource}/restore/all`  |
| `useResourceEmptyTrash(d)`           | `service.emptyTrash()`              | `DELETE {resource}/empty`      |

## Helpers

| Export               | Purpose                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `crudKeys(resource)` | Query-key factory: `.all`, `.list(params)`, `.detail(id)` (hierarchical, for invalidation). |
| `isSoftDelete(d)`    | True if the resource's service supports the trash lifecycle (`getDeleted`).                 |

Endpoint contracts in full: [../crud-usecases.md](../crud-usecases.md).
