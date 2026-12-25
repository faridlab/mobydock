# Data & transport

**Goal:** how data is fetched/mutated, the snake_case↔camelCase bridge, and the wire syntax.

## The hooks

`src/crud/hooks.ts` is the data layer — TanStack Query composed over the generated ports. UI never
touches `ky` or builds URLs.

| Hook                                                                                                     | Does                                                                              | HTTP               |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------ |
| `useResourceList(d, params, opts?)`                                                                      | list with sort/filter/search/`?fields=`/`?include=`; or trash when `opts.trashed` | GET                |
| `useResourceItem(d, id)`                                                                                 | one record                                                                        | GET `/:id`         |
| `useResourceCreate(d)`                                                                                   | create                                                                            | POST               |
| `useResourceUpdate(d)`                                                                                   | full update                                                                       | **PUT** `/:id`     |
| `useResourcePatch(d)`                                                                                    | partial update (inline edit)                                                      | **PATCH** `/:id`   |
| `useResourceDelete(d)`                                                                                   | delete                                                                            | DELETE `/:id`      |
| `useResourceBatchDelete` / `BatchPatch`                                                                  | bulk                                                                              | POST/PATCH `/bulk` |
| soft-delete set (`useResourceRestore`, `…PermanentDelete`, `…EmptyTrash`, `…RestoreAll`, batch variants) | trash lifecycle                                                                   | various            |

Full signatures: [../reference/hooks.md](../reference/hooks.md).

**Query keys & invalidation.** `crudKeys(resource)` produces hierarchical keys (`[resource]`,
`[resource,'list',params]`, `[resource,'detail',id]`). Every mutation invalidates `crudKeys(d.name).all`
on success, so lists and details refetch automatically.

## PUT vs PATCH

- **Form save** → `useResourceUpdate` → **PUT** (full object). The backend requires all fields; a
  partial PUT 400s with "missing field …".
- **Inline cell edit** → `useResourcePatch` → **PATCH** (one field). This is why inline editing uses
  `service.patch`, not `repository.update`.

## The two transports

`src/lib/api/client.ts`:

- **`api`** — `ky` with `prefix = API_BASE_URL` and auth hooks. Used directly for auth
  (`/auth/login`, `/auth/me`, refresh). Hooks: `injectAuth` (JWT bearer), `injectTenant`
  (`x-tenant-slug` from `VITE_TENANT_SLUG`), `refreshOn401` (refresh by the flavour's lane, an httpOnly cookie or a
  traded token, retry with the original body, else emit `auth:logout`), `normalizeError` (→ `ApiError`). An empty
  `VITE_API_BASE_URL` means the page's own origin.
- **`generatedHttp`** — wraps `api` for the **generated** clients and passes each call through the flavour's wire
  adapter (on Backbone, the casing bridge). It's injected once in `main.tsx`:
  `setHttpRequest((input, init) => generatedHttp(input, init))`.

Error helpers: `ApiError`, `toApiError`, `getErrorMessage`.

## Backends: the flavour

What differs between backends lives in a wire and session adapter (`src/lib/api/adapters/`), chosen at build time
with `VITE_API_FLAVOR`: `backbone` (default) or `salt`. Generated code is the same for both; the full
contract of each is [../reference/transport-adapters.md](../reference/transport-adapters.md).

### Pointing the admin at a salt-laravel service

A salt-laravel app (Laravel + Passport, the generic `ApiResourcesController` at `/api/v1/{collection}`,
laravel-search-query filters) needs no change on its side:

1. `VITE_API_FLAVOR=salt`. Leave `VITE_API_BASE_URL` empty and proxy `/api` to the service in development, or set it
   to the service's origin (which must then allow the admin's origin in its CORS settings).
2. Sign-in is `POST /api/v1/user/login` (`{ email, password, remember_me }` → `data.token.access_token`); who the
   person is, `GET /api/v1/user/profile` (`data` with `roles`, and `permissions` beside it); sign-out
   `DELETE /api/v1/user/logout`. Paths spelt otherwise: `setSaltAuthPaths({ … })` from
   `@/lib/api/adapters/salt`. The Passport token is kept across reloads. If the service has a route that trades the
   current token for a new one, name it (`setSaltAuthPaths({ refresh: "api/v1/auth/refresh" })`) and a 401 trades
   the token instead of ending the session; without one, a 401 ends it.
3. Permissions arrive in spatie's spelling, `<table>.<ability>.<scope>` (`categories.read.*`, `*.*.*`). The session
   keeps each as it is (so `can("reports.read.sales")` works on a screen of the product's own) and adds the
   generated spelling: `category:read`; `destroy` (salt's soft delete) is `:delete`, `delete` (its hard delete)
   `:purge`; `*.*.*` is `*:*`.
4. Generate the contracts with an empty module (salt has none) so a client calls `/api/v1/<collection>`; when they
   were generated under a module, `setSaltModules(["<module>"])` drops it. A collection the generator spells
   otherwise than the service (`variant-units` for `variantunits`) is named with `registerSaltCollections`.
5. The engine's lists, records, trash, restore and hard delete work through salt's generic routes, one record or
   several (`selected`) or all. Salt has no bulk create, upsert, count, aggregate or batch update, so those are
   refused with `UnsupportedOperation` (501) rather than approximated.

Two things the service decides, which the adapter cannot see:

- **A filter on a column the model does not list in `$filters` is ignored**, and the list comes back unfiltered.
  Add the column to the model's `$filters` before offering it as a filter.
- **A field the model filters with a method of its own** (`public function status($query, $value)`) is handed the
  parameter as it came, so it reads `status=a,b` and fails on `status[in][]=a` (salt's spelling of a list). Name such
  fields with `setSaltMethodFilters({ orders: ["status"] })` (the salt collection) and a tab or filter on them sends
  `status=a,b`.
- **salt-laravel's own `import` and `export` are empty** (import does nothing; export answers no rows). A product
  that offers the import or export wizard (`setTransferPages`) gives the service an endpoint that does the work.

Bodies and responses are snake_case already, so the salt flavour has no casing bridge (below is the Backbone one).

## The casing bridge (read this)

The webapp is **snake_case** everywhere (Zod, columns, forms, PATCH bodies); the API speaks
**camelCase** (Rust DTOs `rename_all = "camelCase"`). `generatedHttp` bridges at the transport:
request bodies snake→camel, response `data` camel→snake.

It is **shallow** — it rewrites only an object's **own top-level keys**, never nested values. Two
consequences you must remember:

1. **JSON blob columns** (`metadata`, arbitrary nested objects, …) pass through untouched —
   their contents stay exactly as stored.
2. A **hydrated `?include=` relation object stays camelCase** (it's a nested value). That's why a
   relation `label` in `includes` is camelCase (`displayName`), and why the relation filter/
   editor reads the label by both casings.

**Turning it off.** A service that speaks snake_case end to end (bodies and answers alike) keeps the Backbone flavour
and calls `setBackboneCasing("none")` from `@/lib/api/adapters` once at startup: the wire then sends and reads
everything exactly as written ([transport-adapters](../reference/transport-adapters.md)).

Auth responses are camelCase as-is because login/refresh use the raw `api` client (not
`generatedHttp`) — the code reads `accessToken` directly (the refresh token is an httpOnly cookie).

`VITE_API_BASE_URL`: code default `http://localhost:8080`; dev `.env` uses `http://localhost:3000`.

## Wire query syntax (summary)

Built by `useResourceList` + `useListQueryParams.ts`. Full reference: [../search.md](../search.md);
endpoints: [../crud-usecases.md](../crud-usecases.md).

| Concern    | Wire form                            | Notes                                                                            |
| ---------- | ------------------------------------ | -------------------------------------------------------------------------------- |
| Filter     | `field[op]=value`                    | ops must match backbone exactly (eq, ne, gt, gte, contain, in, between, isnull…) |
| Sort       | `field[orderby]=asc\|desc`           | NOT `sortBy`/`sortOrder` (deserialized but never applied)                        |
| Date range | `field[gte]=…` + `field[lte]=…`      | NOT `between` (parser can't split comma for bracket ops)                         |
| Include    | `?include=provider,serviceType`      | camelCase relation names; hydrates nested objects                                |
| Projection | `?fields=id,name,basePrice,provider` | camelCase; engine always adds id + include names + editableFields                |
| Search     | `?search=term`                       |                                                                                  |
| Paginate   | `page` + `limit`                     | response `{ data, total, … }`                                                    |
