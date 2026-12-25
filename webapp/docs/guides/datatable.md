# DataTable

**Goal:** understand everything the list view does and how to control it.

The table is generic and resource-agnostic (`src/components/DataTable.tsx`, TanStack Table headless

- Mantine), driven by `src/crud/pages/ResourceListPage.tsx`. It's **server-side**: `manualPagination`,
  `manualSorting`, `manualFiltering` are all on — the backend does the work; the table just reflects
  state and emits query params.

## Columns

Three sources, assembled by `buildColumns` in `src/crud/columns.tsx`:

1. **Scalar columns** — every compact field from `columnFields(deriveFields(schema))`
   (string/number/boolean/enum/date; excludes text/uuid/relation/json). Rendered by
   `defaultCell` inside an editor unless the field is read-only (see `src/crud/editability.ts`).
2. **Include columns** — one per `includes` entry; shows the related label, is filterable
   by the related record, and editable if its FK is editable. See
   [building-features §3](building-features.md#3-reference-relation-columns).
3. **Row actions** — a trailing `__actions` kebab (`RowActionsMenu.tsx`).

**Default visibility.** With `listSchema` set, `seedVisibility` hides everything except
those columns (`+ id`). Hidden columns stay toggleable.

**Manage columns.** The toolbar ⋮ (`DataTableToolbar.tsx`) lists hideable columns as checkboxes.
Toggling calls `column.toggleVisibility`.

> Caveat: toggling on a column that wasn't in `listFields` shows it, but if the projection didn't
> fetch it the cell is blank until you widen `listFields`. The engine always projects `id` +
> includes + `editableFields`.

## Filtering

Per-column, from the header ⋮ → **Filter**. `ColumnFilterEditor.tsx` picks an editor by field kind
(`src/components/datatable/filter/`):

| Kind        | Editor           | Example ops                                                |
| ----------- | ---------------- | ---------------------------------------------------------- |
| string/text | `StringEditor`   | contain, eq, startwith, in, isnull                         |
| number      | `NumberEditor`   | eq, gt, gte, between, in                                   |
| date        | `DateEditor`     | on, after, between                                         |
| boolean     | `BooleanEditor`  | eq, isnull                                                 |
| enum        | `EnumEditor`     | in, eq                                                     |
| relation    | `RelationEditor` | is / is any of — options fetched from the related resource |

Each emits `{ op, value }`; `useListQueryParams.ts` maps it to the wire as `field[op]=value`. A
relation column maps its id → the FK before sending. Operators must match backbone exactly (unknown
ops are silently dropped) — full list in [../search.md](../search.md).

## Sort

Header ⋮ → Sort. Encoded as `field[orderby]=asc|desc`. Multi-sort is supported. (Note: `sortBy`/
`sortOrder` are **not** used — they deserialize but never apply server-side.)

## Search

The list's search box → `?search=` (debounced). Which fields are searched is the resource's
`search` config (auto-set to the label field).

## Date range

`DateRangeFilter.tsx` dropdown → emitted as `dateField[gte]=…` **and** `dateField[lte]=…` (not
`between`, which the parser can't split for bracket ops). Target column defaults to `created_at`
(`descriptor.dateFilterField`).

A screen of its own (a report) picks its range with `DateRangeInput` and Mantine's `presets` list beside the
calendar; `dateRanges.monthToDate()`, `dateRanges.lastMonth()` and `dateRanges.lastDays(n)` (from
`@/components/form/DateRangeInput`) give the usual ranges on the store's clock:

```tsx
<DateRangeInput
  value={range}
  onChange={setRange}
  presets={[
    { value: dateRanges.monthToDate(), label: "This month" },
    { value: dateRanges.lastMonth(), label: "Last month" },
    { value: dateRanges.lastDays(30), label: "Last 30 days" },
  ]}
/>;
```

## Pagination

Server-side; the table sends `page` + `limit` and reads `{ data, total }`. `keepPreviousData`
keeps rows visible during refetch.

A list the service answers whole (a report with no paging of its own) goes through the same table with
`useLocalTable(rows, { pageSize, sort, sortValue })` from `@/lib/localTable`: it sorts every row in the browser
(numbers by size, texts alphabetically, a missing value last), cuts the pages, starts a new list on page one, and
returns the props to spread on `<DataTable columns={…} {...table} />`.

## Density & export

- **Density** — toolbar ⋮ toggles comfortable/compact (row spacing + font size).
- **CSV writer** — `src/lib/csv.ts` (RFC-4180, no external lib). The engine ships the writer, not a
  page: toolbar ⋮ → Records → "Export to a file" / "Import from a file" open `paths.exporter` /
  `paths.importer`, which a product serves with its own wizard. The entries are hidden until the
  product says so with `setTransferPages({ export: true, import: true })` (`src/crud/transferPages.ts`),
  because without a page the path opens "Record not found".

## Bulk actions

Selecting rows (checkbox column) shows the **selection bar** (`ListSelectionBar.tsx`) inline in the
toolbar: Clear, plus Edit selected (`BulkEditModal` — set one field across all) and Delete selected
in active mode, or Restore / Delete-permanently in trash mode. See
[soft-delete-and-bulk](soft-delete-and-bulk.md). Bulk ops require a generated `service`.

## Row actions

The `__actions` kebab shows View (always), Edit (write-gated), Delete (delete-gated) in active mode,
and Restore / Delete permanently in trash mode — each rendered only if its handler exists.

## Direct editing

Covered in [building-features §2](building-features.md#2-direct-editable-cells) and, in full, in
[reference/cell-editors](../reference/cell-editors.md). It is **on by default**: `editableFieldsOf`
(`src/crud/editability.ts`) takes every field the update schema accepts, minus audit plumbing, opaque
identifiers and a resource's own `readOnlyFields`; `cellEditableFieldsOf` narrows the list cells to a
resource's `cellFields` when it names them, and to those alone under `setListEditing("named")`.

A click, or Enter or F2 on the focused cell, opens the per-kind editor
(`src/components/datatable/celledit/`) in the shared `CellEditorFrame`: Enter saves, Escape puts back, Tab
saves and opens the next editable cell, leaving saves. The save is `useFieldCommit` — shown at once, one
PATCH, Undo in the toast, a refusal shown on the field. A field whose kind has no in-row editor (`json`, a
picture), or that a resource routes there, opens `CellEditDialog` instead. On a phone the row's "Ubah" opens
`CellEditSheet`.

Per-field overrides live in the resource's `editors` export:

```ts
export const editors = {
  spec: { mode: "dialog", input: "json" }, // modal + a pinned inputTokens input
  swatch: "color", // shorthand for { input: "color" }
  qty: { component: QtyStepperCell }, // a custom editor in the shared frame
} as const;
```

A custom editor sits in the same frame as the built-in ones and reads `useCellEditor()` (draft, `setDraft`,
`commit`, `cancel`, error, pending, `fieldProps`); the same values arrive as props
(`CustomCellEditorProps`). There is one write path however a value is edited.

## How a product draws its lists

`setListLook` from `@/crud/listLook` chooses, once at startup, how every generic list draws its header, toolbar, rows
and footer. Every option defaults to the skeleton's own look:

```ts
import { setListLook } from "@/crud/listLook";
setListLook({
  listMenu: "header", // the list's options ("⋯") and the trash beside the create button, not in the toolbar
  countLine: true, // "24 categories · <blurb>" under the title
  search: "fill", // the search box takes the toolbar's free width
  reload: false, // no reload button
  controls: "selects", // filters and sort as select boxes ("All types", "Sort: Position")
  filtersInToolbar: 1, // the rest wait behind "More filters"
  rowActions: "icons", // edit and delete icons on each row (restore and delete-permanently in the trash)
  pagination: "numbered", // "Showing 1–10 of 24 categories" and numbered pages (an offset walk)
});
```

`controls: "icons"` keeps the first `filtersInToolbar` filters beside the search as select boxes and ends the
toolbar with three icon buttons, Filter, Sort and the list's menu (which moves there from the page header, the trash
button staying beside the create button). The Filter popover adds one field at a time ("Add filter", then that
field's value) and narrows the list at once; its icon carries how many filters are set, and the chips under the
toolbar say which. Sort is a menu whose icon names the order in force and shows a dot when it is not the opening one.
A resource still says which filters exist (`filters`, `filterExtras`, `filterOmit`) and which lead (the order of
`filterExtras`).

With `listMenu: "header"` the trash is a page under the list: a back button and the list's name above "Trash", the
number deleted under it, a band saying what the trash is, the search alone in the toolbar and a "Deleted" column (when
and by whom). A resource gives the line after the count with a `blurb` export.

The look of the table is tokens: the column headers (`--bb-th-bg`, `--bb-th-size`, `--bb-th-weight`,
`--bb-th-tracking`, `--bb-th-case`, `--bb-th-height`) and the footer band (`--bb-table-foot-bg`). The heading's
buttons take `--bb-action-height` and `--bb-action-size`.

A list tab's count is quiet figures by default. A product that draws them as pills sets `--bb-tab-count-bg`,
`--bb-tab-count-color`, `--bb-tab-count-pad`, `--bb-tab-count-size`, `--bb-tab-count-weight` and
`--bb-tab-count-line`, and the chosen tab's pill with `--bb-tab-count-active-bg` and `--bb-tab-count-active-color`.
