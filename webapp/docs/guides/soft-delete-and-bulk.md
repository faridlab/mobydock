# Soft delete, trash & bulk actions

**Goal:** the trash lifecycle and bulk operations.

Both require the entity to have a generated **service** (the api client) — most do. The engine
detects it via `isSoftDelete(d)` / `d.service`.

## Soft delete & trash

Records aren't hard-deleted; they're flagged and moved to **trash**, where they can be restored or
permanently removed.

- The list has an **All / Trash** toggle (`src/crud/pages/ResourceListPage.tsx`) when the resource supports it.
- **Active mode** delete → soft delete (moves to trash).
- **Trash mode** shows soft-deleted rows (`service.getDeleted`) with these actions
  (`useResourceActions.tsx`, each behind a confirm dialog + toast):

| Action                        | Scope       | Hook                              |
| ----------------------------- | ----------- | --------------------------------- |
| Restore                       | one row     | `useResourceRestore`              |
| Delete permanently            | one row     | `useResourcePermanentDelete`      |
| Restore selected              | bulk        | `useResourceBatchRestore`         |
| Delete permanently (selected) | bulk        | `useResourceBatchPermanentDelete` |
| Restore all                   | whole trash | `useResourceRestoreAll`           |
| Empty trash                   | whole trash | `useResourceEmptyTrash`           |

Switching All ↔ Trash resets selection, filters, sort, and page.

## Bulk actions

Select rows via the checkbox column → the **selection bar** appears in the toolbar
(`ListSelectionBar.tsx`):

- **Active mode:** _Edit selected_ (opens `BulkEditModal`) and _Delete selected_
  (`useResourceBatchDelete`).
- **Trash mode:** _Restore selected_ and _Delete permanently_.
- _Clear selection_ always.

### Bulk edit modal

`BulkEditModal.tsx` sets **one field to one value across all selected rows** via
`useResourceBatchPatch` → `service.bulkPatch({ ids, patch })` → `PATCH …/bulk`. Editable kinds are
scalars only (string/text/number/boolean/enum/date); the value input mirrors the inline editors and
the value is run through `coerce` before sending.

Bulk ops are **transactional server-side** — one bad id fails the whole request (nothing changes) —
and capped at 1000 ids. See [../crud-usecases.md](../crud-usecases.md) for the endpoint contracts.
