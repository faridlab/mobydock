# Reference: CRUD engine internals (extending the engine)

For **engine maintainers** — people changing the generic CRUD engine itself, not customizing one
entity. If you only want to tune an entity, you almost never need this page; use the Tier-1 config
knobs ([building-features](../guides/building-features.md)) or the config folder's escape hatches
([custom-screens](../guides/custom-screens.md)).

Companion to [ARCHITECTURE §6](../ARCHITECTURE.md#6-the-crud-engine-srccrud) (the high-level map).
This page goes one level deeper: the module responsibilities and the three most common extension
points.

---

## Module map (`src/crud/`)

| File                             | Responsibility                                                                                                       | Key exports                                                                                                                               |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `registry.ts`                    | Global resource map                                                                                                  | `registerResources`, `getResource`, `allResources`                                                                                        |
| `types.ts`                       | All engine types                                                                                                     | `ResourceDescriptor`, `FieldKind`, `FieldMeta`, `CellFormat`, `FieldGroup`, `IncludeConfig`, `FilterSpec`, `SortSpec`, `ResourceOverride` |
| `introspect.ts`                  | Zod schema → `FieldMeta[]`                                                                                           | `deriveFields`, `classify` (internal), `columnFields`, `formFields`, `humanize`                                                           |
| `columns.tsx`                    | Build `ColumnDef[]`                                                                                                  | `buildColumns`, `defaultCell`                                                                                                             |
| `formatTokens.tsx`               | List-cell display tokens                                                                                             | `applyFormat`, `FORMAT_TOKEN_NAMES` — see [format-tokens](format-tokens.md)                                                               |
| `inputTokens.tsx`                | Form input tokens                                                                                                    | `resolveInputToken`, `INPUT_TOKEN_NAMES` — see [input-tokens](input-tokens.md)                                                            |
| `fieldRegistry.tsx`              | `FieldKind` → RHF input                                                                                              | `renderField`                                                                                                                             |
| `domainFieldInputs.tsx`          | Field-name regex → input                                                                                             | `resolveDomainInput`                                                                                                                      |
| `adaptInput.tsx`                 | Wrap an `RHF*` to `CrudFieldInputProps`                                                                              | `adapt`, `isImageField`                                                                                                                   |
| `CrudForm.tsx`                   | Generic RHF+Zod form, group partitioning                                                                             | `CrudForm`                                                                                                                                |
| `hooks.ts`                       | TanStack Query layer                                                                                                 | `useResource*` (see [reference/hooks](hooks.md))                                                                                          |
| `wire.ts`                        | Build backbone bracket query string                                                                                  | `buildListWire`, `filtersToWire`                                                                                                          |
| `coerce.ts`                      | Coerce a value before PATCH                                                                                          | `coerce`                                                                                                                                  |
| `useRelationOptions.ts`          | Fetch a relation's `{value,label}[]`                                                                                 | `useRelationOptions`                                                                                                                      |
| `entityRoles.data.ts`            | Entities that live inside a parent, kept out of the menu                                                             | `NON_MENU_RESOURCES`                                                                                                                      |
| `RecordSurface.tsx`              | The record screen body (fields, lifecycle, actions, related, context)                                                | `RecordSurface`                                                                                                                           |
| `Gate.tsx` / `BulkEditModal.tsx` | Permission gate / bulk PATCH                                                                                         | —                                                                                                                                         |
| `pages/`                         | List helpers only (the routed screens are `src/crud/pages/ResourceListPage`, `RecordDetailPage`, `RecordCreatePage`) | `useListQueryParams`, `useResourceActions`, `ListSelectionBar`                                                                            |

**`src/components/datatable/`** — the resource-agnostic table widget: `DataTable.tsx` (TanStack
Table, `manual{Pagination,Sorting,Filtering}`), `EditableCell.tsx` + `celledit/` (per-kind inline
editors in the shared `CellEditorFrame`; see [cell-editors](cell-editors.md)), `CellEditSheet.tsx` (the phone's
edit sheet), `NestedEditableCell.tsx` (a child's value under its row), `ColumnFilterEditor.tsx` + `filter/` (per-kind filter editors, operator vocab in
`filter/ops.ts`), `DataTableToolbar`, `ColumnHeaderMenu`, `RowActionsMenu`, `DateRangeFilter`.

---

## Extension point 1 — add a `FieldKind`

A `FieldKind` is the classification that drives the presenter, form input, filter, and inline
editor. To add one (e.g. `geopoint`):

1. **Type** — add the literal to `FieldKind` in [`types.ts`](../../src/crud/types.ts).
2. **Classify** — detect it in `classify` in [`introspect.ts`](../../src/crud/introspect.ts).
   Detection runs **in order**; place a narrow rule before a broad one (the `uuid`-vs-`relation`
   split keys off the `_id` name suffix, so name-based rules go inside the `ZodString` branch).
3. **List column?** — decide whether `columnFields` keeps it (it skips `json/text/uuid/relation`)
   and whether `defaultCell` in [`columns.tsx`](../../src/crud/columns.tsx) needs a render case.
4. **Form input** — add a `case` to `renderField` in [`fieldRegistry.tsx`](../../src/crud/fieldRegistry.tsx).
5. **Filter** — add an operator set in [`filter/ops.ts`](../../src/components/datatable/filter/ops.ts)
   and an editor under `filter/`, then wire it in `ColumnFilterEditor`.
6. **Inline editor** (optional) — add a `*Cell` under `celledit/`, pick it in `editorFor` in
   `EditableCell.tsx`, and include the kind in `INLINE_EDIT_KINDS` in `editability.ts`.
7. **Test** — extend `introspect.test.ts` (classification) and `columns.test.ts` (rendering).

Update the table in [reference/field-kinds](field-kinds.md) to match.

## Extension point 2 — add a filter operator

Operators are per-kind vocabularies in
[`filter/ops.ts`](../../src/components/datatable/filter/ops.ts). Each `*_OPS` entry's `value`
**MUST be an exact backbone-orm keyword** ([search.md §1](../search.md)) — unknown operators are
silently dropped by the backend parser, so a typo yields a no-op filter, not an error.

- Add `{ value, label }` to the relevant `*_OPS` array (`TEXT_OPS`, `NUMBER_OPS`, `DATE_OPS`,
  `ENUM_OPS`, …).
- If it carries no value (like `isnull`) add it to `NO_VALUE_OPS`; if it takes two comma-joined
  values, `RANGE_OPS`; if a list, `LIST_OPS`. These Sets tell the editor how the value input
  behaves.
- The wire is emitted as `field[op]=value` by `wire.ts` / `useListQueryParams.ts`. Note the
  date-range filter deliberately emits `gte`+`lte` (not `between`) — see
  [ARCHITECTURE §7](../ARCHITECTURE.md#7-wire-conventions).

## Extension point 3 — add an inline cell editor

Per-kind inline editors live in `src/components/datatable/celledit/` (one file per kind). Each is only the
input: it reads its draft and the props for a Mantine input from `useCellEditor()` and sits in
`CellEditorFrame`, which owns the keyboard, blur, click guard, error display and layout
([cell-editors](cell-editors.md)). `celledit/types.ts` holds what an editor is told about its field
(`CellEditorProps`) and the minimum widths. To add or change one:

- Implement the editor on `useCellEditor()`: `setDraft` while typing, `pick(v)` for a value chosen from a
  list; never handle Enter, Escape or Tab yourself.
- Pick it for its kind in `editorFor` (`EditableCell.tsx`); the phone sheet uses the same function.
- `EditableCell.tsx` validates, skips a no-op and saves through `useFieldCommit` (**PATCH the changed
  field**, shown at once, Undo, the refusal on the field). The read-only view reuses `defaultCell`.
- Test it in `EditableCell.test.tsx` on the `listing` fixture.

## Hard constraints when extending

- **Keep `src/generated/**` pure** (no framework imports), enforced by
  [`generated-purity.test.ts`](../../src/__tests__/generated-purity.test.ts). Per-entity config lives
  outside, in `src/resources/<name>/`; input/format choices stay **string tokens** there so the data
  is terse and guard-testable.
- **Extend by data/contract, not per-entity forks** (OCP). New capability = a new kind/token/op or
  a descriptor field — never an `if (resource === "order")` branch.
- **Don't add a repository/use-case layer.** Compose TanStack Query over the generated ports; the
  generated `application/` layer is parity-only and the webapp bypasses it
  ([CLAUDE.md §5](../../CLAUDE.md)).
- **One job per file.** When a `switch` grows, split per case behind a shared props type — the
  pattern `filter/` and `celledit/` already follow ([CONTRIBUTING.md](../CONTRIBUTING.md)).

## See also

- [ARCHITECTURE](../ARCHITECTURE.md) — the full build, transport, wire, and end-to-end flow.
- [field-kinds](field-kinds.md) · [input-tokens](input-tokens.md) · [format-tokens](format-tokens.md) — the data tables this engine reads.
- [hooks](hooks.md) · [resource-descriptor](resource-descriptor.md) — the consumer-facing API surface.
