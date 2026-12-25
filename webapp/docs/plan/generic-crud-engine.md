# Plan: Generic, schema-driven CRUD engine for backbone-webapp (inspired by sugar-react)

## Context

`sugar-react` (the user's older MUI admin) is a **config-driven CRUD engine**: each resource declares `columns`/`forms`/`data` files in a registry keyed by a `:collection` route param; generic `ResourcesIndex`/`ResourcesDetail` screens render list/detail/create/edit/delete for _any_ resource; a `FormGenerator` maps a field `type` → component; routes are generic (`/:collection`, `/:collection/create`, `/:collection/:id`); customization is per-resource (`renderCell`, custom field, or a full custom screen).

We want the same "declare a model → get full CRUD, easy to customize" ergonomics in `backbone-webapp` — but with a decisive advantage: **the generated contracts already ARE the model.** Each entity has a generated Zod schema (`createXSchema`/`updateXSchema`/`xSchema`), an entity type, enums, and a repository port (`getXRepository()` with `findAll/findById/create/update/delete`). So instead of hand-writing `columns`/`forms` per resource, the engine **derives columns, form fields, and validation from the generated Zod schema**, and a thin per-resource descriptor only overrides what's special.

**Decisions (this session):** Hybrid (auto-derive + overrides) · descriptors hand-written in the app (phenotype stays hand-written) · dynamic registry routes (`/$resource/...`) · richer detail with tabs/related sub-resources.

**Outcome:** add a resource = one small descriptor + a nav entry → full list/show/create/edit/delete; override a cell/field/page trivially; related records shown as detail tabs.

## Reused building blocks (do NOT rebuild)

- `src/components/DataTable.tsx` — generic TanStack Table + Mantine, server pagination/sorting. The list view renders this with derived `ColumnDef[]`.
- `src/components/form/inputs.tsx` — `RHFTextInput/RHFNumberInput/RHFSelect/RHFSwitch` (RHF↔Mantine). Extend with a few inputs.
- `src/lib/query/queryClient.ts` — `qk` factory (add a generic `crudKeys(resource)`).
- `src/lib/format.ts` — currency/date formatters (used by default cell renderers).
- `src/auth/AuthProvider.tsx` — `<Can permission>` + `useAuth().can` (row actions + route guards).
- Mantine `modals.openConfirmModal` + `notifications` (delete confirm + toasts) — the reference CRUD pattern.
- Generated per entity: `getXRepository()` (the `CrudRepository` port), `createXSchema`/`updateXSchema`/`XQueryParams`, enum `XValues` — from `@/generated/<module>/...`.

## Build: the CRUD engine (`src/crud/`)

1. **`src/crud/types.ts`** — `FieldMeta` (`name`, `kind: 'string'|'text'|'number'|'boolean'|'enum'|'date'|'uuid'|'relation'|'json'`, `required`, `enumValues?`, `default?`), and `ResourceDescriptor<T>`:
   - `name` (route key), `label {singular, plural}`, `repository: () => CrudRepository<...>`, `schema {create, update, entity}`, `idField?='id'`, `labelField?`, `permissions? {read,write,delete}`.
   - Optional **overrides**: `columns?: ColumnOverride[]` (`{ field, header?, cell?, hidden?, sortable? }`), `fields?: FieldOverride[]` (`{ field, label?, input?, options?, relation?, hidden? }`), `search?: string[]`, `detail? { tabs: DetailTab[] }`, and an escape hatch `pages? { list?, detail?, form? }` (replace a whole screen, sugar-react style).
   - `DetailTab = { label; resource?; foreignKey?; component? }` (related sub-resource list or custom component).

2. **`src/crud/introspect.ts`** — the "read the model" core: `deriveFields(zodObject): FieldMeta[]`. Walk `schema.shape`, unwrap `ZodOptional/ZodNullable/ZodDefault/ZodEffects` (`_def.innerType`/`_def.schema`), classify by `_def.typeName`: `ZodEnum`→enum (`_def.values`), `ZodNumber`→number, `ZodBoolean`→boolean, `z.string().datetime()`→date, `z.string().uuid()` named `*_id`→relation, `z.record`→json (hidden by default), else string/text. Default label = `snake_case → Title Case`. This is what makes resources zero-config; overrides refine it.

3. **`src/crud/fieldRegistry.tsx`** — `FieldMeta.kind` → RHF input. Reuses `form/inputs.tsx`; the descriptor `FieldOverride.input` supplies a custom component (the customization seam, like sugar-react's `component`/new `type`).

4. **Extend `src/components/form/inputs.tsx`** — add `RHFTextarea` (Mantine `Textarea`), `RHFDateInput` (`@mantine/dates` `DateInput`, already a dep), `RHFAsyncSelect` (relation autocomplete: fetches options via a related `getXRepository().findAll`, stores the id, shows `labelField`).

5. **`src/crud/columns.tsx`** — `buildColumns(descriptor): ColumnDef<T>[]` from derived fields + overrides → default cells (enum/boolean→Mantine `Badge`, date→formatted, `*price*`→currency format, relation→`labelField`), plus an **actions column** (view/edit/delete gated by `<Can>`).

6. **`src/crud/hooks.ts`** — generic `useResourceList/useResourceItem/useResourceCreate/useResourceUpdate/useResourceDelete(descriptor)` over `descriptor.repository()`, keyed by `crudKeys(descriptor.name)`. Generalizes the per-feature data hooks.

7. **`src/crud/CrudForm.tsx`** — generic RHF form: `useForm({ resolver: zodResolver(mode==='create'?create:update) , defaultValues })`, renders fields via the registry (respecting `hidden`/order/overrides). A `readOnly` mode powers the detail "show" view (sugar-react parity).

8. **`src/crud/pages/`** (each resolves the descriptor from the `$resource` param via the registry; if `descriptor.pages.<x>` is set, render that instead):
   - `ResourceListPage.tsx` — title + "New" (write-gated), debounced search → `findAll({search})`, `DataTable` with `buildColumns`, row actions (navigate / delete-with-confirm).
   - `ResourceFormPage.tsx` — create/edit via `CrudForm` + create/update mutation + notification + navigate.
   - `ResourceDetailPage.tsx` — read-only `CrudForm` (show) with an **inline Edit toggle** + Delete, plus **Mantine `Tabs`**: a default "Detail" tab and one tab per `descriptor.detail.tabs` (a nested filtered list `findAll({ [foreignKey]: id })` or a custom component).

9. **`src/resources/`** — `index.ts` exports the registry `{ [name]: ResourceDescriptor }` + `getResource(name)`; a reference descriptor (e.g. `product.ts` for `Product`) wires `getProductRepository`, the generated create/update schemas, labels, a custom cell, and (later) a related tab. This replaces a hand-written `features/<entity>/*` folder with a ~30-line descriptor.

10. **`src/router.tsx`** — add under `protectedRoute`: `/$resource`, `/$resource/new`, `/$resource/$id`, `/$resource/$id/edit` → the generic pages; a generic `beforeLoad` resolves the descriptor and enforces `descriptor.permissions`. The index redirect points at the first registered resource (it now flows through `$resource`).

11. **`src/components/AppLayout.tsx`** — generate the nav from the registry (permission-gated), instead of hard-coding a route.

## Customization ergonomics (the "easy to customize" requirement)

- Custom cell: `columns: [{ field: 'status', cell: (row) => <Badge>… </Badge> }]`.
- Custom/replaced field input or relation: `fields: [{ field: 'category_id', relation: { resource: 'category', labelField: 'name' } }]` or `{ field, input: MyInput }`.
- Hide fields: `fields: [{ field: 'metadata', hidden: true }]`.
- Replace a whole screen: `pages: { detail: MyProductDetail }`.
- Related records: `detail: { tabs: [{ label: 'Variants', resource: 'product_variant', foreignKey: 'product_id' }] }`.

## Verification

1. `pnpm dev` → the reference resource now renders via the generic engine: list (search/sort/paginate), create, show (read-only with tabs), inline edit, delete-with-confirm — all working against the generated `Product` repository + Zod.
2. Add a **second resource** (e.g. `Category`) as a descriptor + nav entry only — confirm full CRUD with zero extra code (proves the engine).
3. Add a `detail.tabs` related list to the reference resource and confirm the nested filtered list renders.
4. Unit test `src/crud/introspect.test.ts`: `deriveFields(createProductSchema)` yields the expected field kinds (enum for `status`, number for `price`, boolean for `is_active`, relation for `*_id`).
5. `pnpm test` green (incl. existing purity guard), `tsc --noEmit` 0 errors, `pnpm build` OK.
