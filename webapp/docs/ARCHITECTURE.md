# ARCHITECTURE.md — Backbone Admin Webapp

Deep reference for **how this webapp is built**. `CLAUDE.md` is the lean rule
sheet (read it first); this file is the on-demand detail behind those rules.

Companions: [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md) (WHY the stack/decisions),
[`search.md`](search.md) (backbone-orm query syntax), [`crud-usecases.md`](crud-usecases.md)
(the 21 REST endpoints every resource exposes).

## Contents

1. [The one-sentence architecture](#1-the-one-sentence-architecture)
2. [Generated code layout](#2-generated-code-layout)
3. [Generated contracts (shared/crud)](#3-generated-contracts-sharedcrud)
4. [Transport & the casing bridge](#4-transport--the-casing-bridge)
5. [Auto-derivation: schema → resource](#5-auto-derivation-schema--resource)
6. [The CRUD engine (`src/crud`)](#6-the-crud-engine-srccrud)
7. [Wire conventions](#7-wire-conventions)
8. [End-to-end flow](#8-end-to-end-flow)
9. [Guards & regeneration](#9-guards--regeneration)

---

## 1. The one-sentence architecture

A schema generator emits **pure, framework-free TypeScript** (Zod schemas + Clean-
Architecture ports) under `src/generated/`; a single **generic engine** in `src/crud/`
discovers every generated entity at startup and renders it as a full list/detail/form
CRUD screen — so there is **no per-entity hand-written code**. You customize an entity
by authoring a few small exports in its user-owned config folder `src/resources/<name>/index.ts`.

```
schema (SOT, upstream)
   │  metaphor schema generate:webapp backbone --output backbone-webapp   (pnpm schema:gen)
   ▼
src/generated/<module>/…   ← pure TS: Zod + Clean-Arch ports (NEVER hand-edit, except CUSTOM blocks)
   │  import.meta.glob (src/resources/index.ts)
   ▼
ResourceDescriptor[]  → registry  → generic routes/list/detail/form (src/crud + src/components/datatable)
```

---

## 2. Generated code layout

`src/generated/` is **module-first**. Modules are whatever your schema defines — for
example a `backbone` product module plus shared platform modules such as an identity/auth
module and a file-storage module. Each module mirrors Clean Architecture; `shared/` holds
the abstractions they all extend.

```
src/generated/
├── <module>/
│   ├── domain/
│   │   ├── entity/        <Entity>.schema.ts  (Zod + CUSTOM block)  +  <Entity>.ts (model helpers)
│   │   ├── repository/    <Entity>Repository.ts        (port: extends CrudRepository)
│   │   └── service/       <Entity>Service.ts           (port: extends SoftDeleteCrudService + accessor)
│   ├── application/
│   │   ├── services/      <Entity>AppService.ts        (makeCrudAppService)
│   │   └── usecases/      <Entity>UseCases.ts          (makeCrudUseCases)
│   └── infrastructure/
│       ├── api/           <Entity>ApiClient.ts         (REST client: extends SoftDeleteCrudApiClient)
│       ├── repository/    <Entity>RepositoryImpl.ts    (extends BaseRepositoryImpl, wraps the api client)
│       └── initServices.ts                             (registers domain/service accessors)
├── shared/{crud,entity,http,types}/…
└── metaphor.codegen.yaml                               (ownership manifest)
```

**Per-entity files** (example: `Product` in the `backbone` module):

- `domain/entity/Product.schema.ts` — the Zod surface:
  `productSchema` (entity), `createProductSchema`,
  `updateProductSchema`, `patchProductSchema`, `…QuerySchema`,
  `…FilterSchema`, inferred `Product` type — then a **`CUSTOM` block** (§5).
- `domain/entity/Product.ts` — `ProductWithRelations` interface +
  helpers (`createProduct`, `isProduct`, `cloneProduct`,
  `equalsProduct`). Pure functions, no I/O.
- `infrastructure/api/ProductApiClient.ts` — `class … extends
  SoftDeleteCrudApiClient<…>` declaring `module=''` and `collection='products'`;
  `getProductApiClient()` returns a lazy singleton.
- `infrastructure/repository/ProductRepositoryImpl.ts` — `class … extends
  BaseRepositoryImpl<…>` constructed with the api client; `getProductRepository()`.

> **What the webapp actually uses.** The engine consumes the two **infrastructure ports**
> only: `get<Entity>Repository()` (the data port) and `get<Entity>ApiClient()` (the
> service port, which carries batch + soft-delete ops). The generated **`application/`
> layer and the `domain/service` accessor + `initServices` are NOT used by the webapp** —
> they exist for Clean-Architecture / mobile-KMP parity. React composes TanStack Query
> directly over the ports; adding a hand-written use-case layer here would duplicate
> Query's job (see CLAUDE.md "TanStack Query = the native adapter").

---

## 3. Generated contracts (`shared/crud`)

`src/generated/shared/crud/` defines the generic contracts every entity extends.

**`CrudRepository<T,C,U,Q,F>`** — the data port the engine's queries use:
`findById`, `findByIdOrThrow`, `findAll(params?, filters?)`, `create`,
**`update(id, input)` → PUT (full replace)**, `delete`, `exists`, `count`,
`bulkCreate`, `upsert`, `createMany`, `deleteMany`.

**`CrudService<T,C,U,Q,F>`** — adds what the repository lacks:
`getAll`/`getById`, `create`, `update`, **`patch(id, Partial<U>)` → PATCH (one field)**,
`bulkCreate`, `bulkDelete`, `bulkUpdate`, **`bulkPatch({ids, patch} | {items})`**.

**`SoftDeleteCrudService<…>` extends `CrudService`** — the trash lifecycle:
`getDeleted`, `getDeletedById`, `restore`, `permanentDelete`, `emptyTrash`,
`countDeleted`, `bulkRestore`, `restoreAll`, `bulkPermanentDelete`.

The **api client** (`BaseCrudApiClient` / `SoftDeleteCrudApiClient`) is the concrete
implementation of the service contract and builds REST URLs:

```
basePath = `${VITE_API_BASE_URL}/api/v1${module ? '/'+module : ''}/${collection}`
```

The product module (`backbone`) uses `module=''` → mounts at `/api/v1/<collection>`;
other platform modules (e.g. identity/auth, file storage) mount under
`/api/v1/<module>/<collection>`.

Lists return **`PaginatedResponse<T>`** (`shared/types/pagination.ts`):
`{ data, total, page, limit, totalPages, hasNext, hasPrev }`.

**`PUT` vs `PATCH` matters.** The full edit form sends the whole object →
`repository.update` → **PUT** (the backend requires all fields). Inline cell editing
sends one field → `service.patch` → **PATCH**. Using PUT for a single field 400s with
"missing field …".

---

## 4. Transport & the casing bridge

`src/lib/api/client.ts` exposes two transports:

- **`api`** — `ky.create({ prefix: API_BASE_URL, hooks: authHooks })`. Used
  directly for auth (`/auth/login`, `/auth/me`, refresh). Auth hooks: `injectAuth`
  (JWT bearer), `injectTenant` (`x-tenant-slug` from `VITE_TENANT_SLUG`, for hosts that
  cannot name a tenant), `refreshOn401` (refresh by cookie + retry with the original body,
  else `auth:logout` event), `normalizeError` (→ `ApiError`, reading both `{message}` and
  `{error:{message}}` envelopes, plain-text refusals and the service's `violations`).
  Helpers: `ApiError`, `toApiError`, `getErrorMessage`.
- **Session tokens.** The refresh token is an httpOnly cookie the service sets on sign-in; the
  page never sees it and the auth calls send `credentials: include`. The access token lives in
  memory only and is minted again from the cookie on reload (`tryRefresh`). A 5xx or a network
  failure during refresh keeps the session; only a 401 ends it. See `src/auth/tokenStore.ts`.
- **What leaves with a session.** Sign-out, a refused refresh in use and a rejected account
  clear the cached profile and query data, and also what a person's work left in web storage:
  the undo journal, the record panel's tabs, recent records and unsaved uploads
  (`src/auth/deviceData.ts`). A reload, an offline restore and a session that lapsed with the
  browser keep them; if somebody else then signs in, they go first. Preferences and the offline
  queue (owner-scoped, unsent work) stay.
- **Wording errors.** `src/lib/errorText.ts` words every validation and service error from one
  code-keyed table, so a translator edits a single file.
- **`generatedHttp`** — wraps `api` for the generated clients and is injected once in
  `main.tsx`: `setHttpRequest((input, init) => generatedHttp(input, init))`
  (`setHttpRequest` lives in `src/generated/shared/http/index.ts`; the default is bare
  `fetch`). It applies the **casing bridge**.

**`VITE_API_BASE_URL`**: `client.ts` defaults to `http://localhost:8080`; local `.env`
points at `http://localhost:3000` (the dev service / Swagger port).

### The casing bridge (SHALLOW)

The webapp is **snake_case** throughout (Zod schemas, columns, forms); the API speaks
**camelCase** (Rust DTOs use `rename_all = "camelCase"`). `generatedHttp` bridges at the
transport: request bodies snake→camel, response `data` camel→snake.

Conversion is **shallow by design** — it rewrites only an object's **own top-level keys**
and never recurses into values. That keeps the contents of JSON blob columns
(`metadata`, arbitrary nested objects, …) byte-for-byte as stored, with no denylist
to maintain. Two consequences to remember:

- A **hydrated `?include=` relation object stays camelCase** (it's a nested value). That's
  why include labels are read with a **camelCase key** — an `includes` entry uses
  `label: "displayName"`, not `display_name`.
- **Auth responses are camelCase** as-is: login/refresh go through the raw `api` client
  (not `generatedHttp`), so the code reads `accessToken` directly (the refresh token is the cookie).

---

## 5. Auto-derivation: schema → resource

`src/resources/index.ts` builds the resource list with **zero per-entity config**. It is a chunk of
its own (the descriptors pull in the generated contracts, every resource's config and the screens and
inputs a config names), so nothing in the first load imports it: the signed-in shell's route guard
awaits `loadResources()` (`src/crud/loadResources.ts`), and `main.tsx` calls `warmResources()` so the
chunk is on its way before it is asked for (at once for a returning session, in idle time on the
sign-in page). Every screen under the shell finds the registry full; a page before sign-in never reads
a descriptor. `src/__tests__/firstLoad.graph.test.ts` fails with the import chain if the start page
imports it statically again.

The product's shell registrations (an app's overview, the menus, the search's resources, the counts, the phone
tab bar) follow it out: they live in `src/shellSetup.ts`, a chunk of its own that `loadResources()` fetches
beside the registry and runs before the shell's first screen, so what they import stays out of the first
load too. Registrations the start page or the route guard reads before that (the role a person is held to,
the page's brand, the registration switch) stay in `main.tsx`; a page before sign-in that needs one from the
setup (the invitation page) awaits `loadShellSetup()`.

It discovers generated artifacts + per-resource config via `import.meta.glob` (eager):

```ts
"../generated/*/domain/entity/*.schema.ts"; // Zod schemas
"../generated/*/infrastructure/repository/*RepositoryImpl.ts"; // get<Entity>Repository()
"../generated/*/infrastructure/api/*ApiClient.ts"; // get<Entity>ApiClient()
"./*/index.ts"; // src/resources/<name>/ config folders (Tier-1 knobs)
```

For each schema it `buildDescriptor`s a thin **`ResourceDescriptor`**:

- `repository` = `get<Entity>Repository()` factory (no repo → not a CRUD resource → skipped).
- `service` = `get<Entity>ApiClient()` factory (optional; carries batch/soft-delete ops).
- `schema` = `{ entity, create, update }` from `<camel>Schema` / `create…` / `update…`.
- `name` = kebab-case of the entity; duplicates across modules are namespaced `module-name`.
- The **Tier-1 knobs** come from the resource config folder `src/resources/<name>/index.ts`,
  each falling back to a same-named generated CUSTOM-block export during migration:
  - **`listFields`** = keys of `listSchema.shape` (fallback `<camel>ListSchema`).
  - **`readOnlyFields`** = the `readOnlyFields` array (fallback `<camel>ReadOnlyFields`).
  - **`editors`** = the `editors` record (fallback `<camel>Editors`).
  - **`editableFields`** = keys of `editSchema.shape` (fallback `<camel>EditSchema`) — an
    explicit whitelist that REPLACES the default editability policy; rarely needed.
  - **`includes`** = the `includes` const (fallback `<camel>Includes`).
  - **`formats`** = the `formats` record (fallback `<camel>Formats`).
  - **`groups`** = the `fieldGroups` array (fallback `<camel>FieldGroups`).
- `labelField` = first of `name|title|label|code|slug|email|full_name|…`, else first string.

### The resource config folder — how you customize an entity

Per-entity config lives in a **user-owned** folder `src/resources/<resource-name>/index.ts` (folder
name = the resource key). A handful of optional exports drive the engine — three shown here
(example, `product`), plus `formats` (list-cell display) and `fieldGroups` (form sections):

```ts
// src/resources/product/index.ts
import { productSchema } from "@/generated/backbone/domain/entity/Product.schema";

export const schema = productSchema;

// Default LIST columns (others start hidden, still toggleable) → descriptor.listFields
export const listSchema = schema.pick({ name: true, price: true });

// Direct editing is ON for every patchable field. Narrow it → descriptor.readOnlyFields,
// and change HOW one field is edited → descriptor.editors.
export const readOnlyFields = ["posted_total"] as const;
export const editors = { spec: { mode: "dialog", input: "json" } } as const;

// Reference columns: show a label instead of the raw FK uuid → descriptor.includes.
// A relation the module declares is hydrated by ?include=; any other (cross-module)
// is resolved in the webapp — target records read by id, raw id when refused.
export const includes = [
  { name: "category", fk: "category_id", resource: "category", label: "name" },
] as const;
```

| Export           | Type                                             | Drives                                                                                                                                                                  | Absent → default                                                            |
| ---------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `listSchema`     | Zod `.pick()`                                    | default list columns                                                                                                                                                    | all columns shown                                                           |
| `readOnlyFields` | `string[]`                                       | cells kept read-only                                                                                                                                                    | every patchable field is editable                                           |
| `editors`        | `Record<field, token \| {mode,input,component}>` | per-field edit mode, pinned dialog input, custom editor                                                                                                                 | in-row editor for the kind; dialog for `json`                               |
| `includes`       | `{name,fk,resource,label}[]`                     | reference label columns — `?include=` where the module declares the relation, else records read by id in the webapp (`useRefLookups`), raw id when that read is refused | raw FK uuid                                                                 |
| `formats`        | `Record<field, token \| fn>`                     | list-cell display formatting; non-field key → virtual column                                                                                                            | name/kind heuristic ([reference/format-tokens](reference/format-tokens.md)) |
| `fieldGroups`    | `{title, fields[]}[]`                            | form `<Fieldset>` sections + per-field input token                                                                                                                      | flat grid ([guides/grouped-form-fields](guides/grouped-form-fields.md))     |

`name` = relation key (snake_case; camelCased on the wire). `fk` = local FK column.
`resource` = the target's registry key (for the relation editor's option list).
`label` = field on the hydrated object to display (**camelCase**, see §4).

> **Migration status.** This config used to live in the generated schema's `// <<< CUSTOM … // END
> CUSTOM` block. The webapp now reads `src/resources/<name>/` first and the CUSTOM block only as a
> fallback; the generated blocks remain in place but are no longer the source of truth.

---

## 6. The CRUD engine (`src/crud`)

Generic, schema-driven — no entity-specific code. One responsibility per file:

| File                           | Responsibility                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry.ts`                  | `registerResources` / `getResource` / `allResources` — the global resource map                                                                                                                                                                                                                                                                             |
| `types.ts`                     | `ResourceDescriptor` (name, label, repository, service, schema, idField, labelField, permissions, **listFields**, **editableFields**, **readOnlyFields**, **editors**, **includes**, **formats**, **groups**, columns, fields, search, dateFilterField, detail, pages), `FieldKind`, `CellFormat`, `FieldGroup`, `FilterSpec`, `SortSpec`, `IncludeConfig` |
| `formatTokens.tsx`             | List-cell display tokens (`currency`/`percent`/`date`/…): `applyFormat`, `FORMAT_TOKEN_NAMES` ([reference/format-tokens](reference/format-tokens.md))                                                                                                                                                                                                      |
| `inputTokens.tsx`              | Form input tokens (`currency`/`nik`/`dateRange`/…): `resolveInputToken`, `INPUT_TOKEN_NAMES` ([reference/input-tokens](reference/input-tokens.md))                                                                                                                                                                                                         |
| `introspect.ts`                | Read the Zod schema → `FieldMeta[]`. `classify` (FieldKind: string/text/number/boolean/enum/date/uuid/relation/json), `deriveFields`, `columnFields`, `formFields`, `humanize`                                                                                                                                                                             |
| `columns.tsx`                  | `buildColumns` (selection + scalar + include + virtual + actions cols), `defaultCell` (read-only presenter; honors `formats`), wires `EditableCell` and `RowActionsMenu`                                                                                                                                                                                   |
| `hooks.ts`                     | TanStack Query layer: `useResourceList` (builds `?fields=`/`?include=`/filter/sort wire), `useResourceItem`, `useResourceCreate`, `useResourceUpdate` (**PUT**), `useResourcePatch` (**PATCH**, inline edit), `useResourceDelete`, batch + soft-delete hooks, `crudKeys`, `isSoftDelete`                                                                   |
| `CrudForm.tsx`                 | Generic RHF + Zod form (create/edit), fields from the schema                                                                                                                                                                                                                                                                                               |
| `fieldRegistry.tsx`            | `renderField`: FieldKind → RHF input (relation → async select)                                                                                                                                                                                                                                                                                             |
| `BulkEditModal.tsx`            | Set one field across selected rows → `bulkPatch`                                                                                                                                                                                                                                                                                                           |
| `coerce.ts`                    | Value coercion before PATCH (shared by bulk + inline edit)                                                                                                                                                                                                                                                                                                 |
| `useRelationOptions.ts`        | Fetch a related resource's rows as `{value,label}[]` (dual-casing label)                                                                                                                                                                                                                                                                                   |
| `entityRoles.data.ts`          | Which entities live inside a parent record rather than in the menu (`nav-classification.test.ts`)                                                                                                                                                                                                                                                          |
| `RecordSurface.tsx`            | The record screen's body: fields, lifecycle, actions, related collections, context pane                                                                                                                                                                                                                                                                    |
| `Gate.tsx`                     | Permission gate (renders children when permission absent or granted)                                                                                                                                                                                                                                                                                       |
| `buildResources.ts`            | Builds each descriptor from the generated layer and the `src/resources/<name>/` config                                                                                                                                                                                                                                                                     |
| `pages/useListQueryParams.ts`  | Table UI state → `SortSpec[]` + `FilterSpec[]` (incl. relation-col→FK, date-range)                                                                                                                                                                                                                                                                         |
| `pages/useResourceActions.tsx` | All delete/restore/trash side-effects + confirm dialogs + toasts                                                                                                                                                                                                                                                                                           |
| `pages/ListSelectionBar.tsx`   | Bulk-action bar (shown when rows selected)                                                                                                                                                                                                                                                                                                                 |

The routed list, detail and create screens are not in `src/crud`: they are `src/crud/pages/ResourceListPage.tsx`,
`RecordDetailPage.tsx` and `RecordCreatePage.tsx`. The sidebar reads the menu registry (`src/menu/`).
`src/crud/pages/` keeps only the list helpers above.

**`src/components/datatable/`** — the table widget (resource-agnostic): `DataTable.tsx`
(TanStack Table, `manual{Pagination,Sorting,Filtering}`), `ColumnHeaderMenu`,
`DataTableToolbar`, `DateRangeFilter`, `RowActionsMenu`, `ColumnFilterEditor` + `filter/`
(per-kind filter editors), `EditableCell` + `celledit/` (per-kind inline editors).

---

## 7. Wire conventions

The backend uses backbone-orm's bracket query syntax — full reference in
[`search.md`](search.md); the endpoint set is in [`crud-usecases.md`](crud-usecases.md).
What the engine emits (`hooks.ts` + `useListQueryParams.ts`):

- **Filters** — `field[op]=value` (e.g. `is_active[eq]=true`, `status[ne]=closed`).
  Ops must match backbone exactly (`eq ne gt gte lt lte contain in between isnull …`);
  unknown ops are silently dropped.
- **Sort** — `field[orderby]=asc|desc`. **Not** `sortBy`/`sortOrder` — those HTTP fields
  deserialize but are never applied.
- **Date range** — emitted as `field[gte]=…` + `field[lte]=…`, **not** `between` (the
  parser doesn't split a comma value for bracket ops → 0 params → 500).
- **`?include=`** — comma list of relation names, **camelCased** on the wire
  (`include=category,owner`). Hydrates nested relation objects (which stay camelCase).
  Only relations the resource's schema declares (`descriptor.includableRelations`) are
  sent — the service **refuses** an unknown include with a 400. An `includes` entry
  naming anything else is resolved client-side: the target records are read by id from
  the target resource's own route, one batched `id[in]` per resource for the rows on
  screen (`src/crud/useRefLookups.ts`), cached in the list cache; a refused read
  (403/404 — no permission on the target) falls back to the shortened raw id.
- **`?fields=`** — projection from `listFields`, **camelCased**. The set MUST also carry
  the **id**, every **expanded include relation name**, the **fk of every client-resolved
  include**, and every **editableField** — `fields` strips any key it doesn't list
  (including hydrated relations and the value an inline editor needs to seed). Absent
  `listFields` → no `fields` param → all columns returned.

---

## 8. End-to-end flow

**List render.**
`src/crud/pages/ResourceListPage.tsx` → `useListQueryParams` maps table state to specs →
`useResourceList(descriptor, …)` builds the wire (`page`, `limit`, `search`,
`field[op]=value`, `field[orderby]=dir`, `include=…`, `fields=…`) →
`descriptor.repository().findAll(query, wire)` → generated `ApiClient` builds the URL →
`generatedHttp` (request snake→camel) → `ky` (adds JWT, refresh on 401) → backend →
response `data` camel→snake → `PaginatedResponse` → rows render; `defaultCell` presents
each cell, include columns show the hydrated label (or the client-resolved one, then the
shortened raw id when the lookup is refused).

**Direct edit.**
Every patchable field is editable unless a resource says otherwise (`src/crud/editability.ts`
decides; `readOnlyFields` narrows it). Single-click a cell → `EditableCell` swaps to the
per-kind editor, or opens `CellEditDialog` for a field no cell is big enough for (json, an
upload, anything a resource routes there) → commit → `useResourcePatch` →
`descriptor.service().patch(id, { field: value })`
→ **PATCH** one field → on success the list query invalidates and refetches, so a relation's
label re-hydrates (no optimistic update). `useResourceUpdate` (**PUT**) is reserved for the
full form.

---

## 9. Guards & regeneration

- **Purity guard** — `src/__tests__/generated-purity.test.ts` scans `src/generated/**` and
  fails if any file imports a framework. Forbidden: `react`, `react-dom`, `@mantine/`,
  `@tanstack/`, `ky`, `@hookform/`, `react-hook-form`, `react-router`, `nice-grpc`,
  `@sentry/`. Allowed: `zod`, relative paths, and the `@/generated/…` alias.
- **Lint** — `biome.json` ignores `src/generated/**` (generated code isn't hand-styled).
- **Ownership** — `src/generated/metaphor.codegen.yaml`:
  `generated:` (`*/domain/**`, `*/application/**`, `*/infrastructure/**`, `shared/**`) is
  overwritten on every regen; `user_owned:` (`features/**`, `components/**`, `auth/**`,
  `lib/**`, `hooks/**`, **`resources/**`**) is never touched — that's where per-resource Tier-1
  config now lives (`src/resources/<name>/index.ts`). The `CUSTOM` block inside a `*.schema.ts` is the
  one in-generated-tree exception that survives.
- **Regenerate** — `pnpm schema:gen`
  (`metaphor schema generate:webapp backbone --output backbone-webapp`). Idempotent:
  output depends only on the schema. To change generated logic, change the **schema** and
  regen — never hand-edit outside a CUSTOM block.
