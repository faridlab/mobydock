# CLAUDE.md — Backbone Admin Webapp

> **In Mobydock this folder is a public copy of the skeleton.** Mobydock's own page is `src/mobydock/`, built by
> `vite.mobydock.config.ts` into `page/`; read the `CLAUDE.md` of the repository first. Change the rest only to take over a
> newer skeleton, and keep product names out. "This repo" below means the skeleton.

Behavior rules for working in this repo. Lean and prescriptive. Read it fully
before changing code. Depth lives in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
(how it's built), [`docs/PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md) (why),
[`docs/search.md`](docs/search.md) (query syntax), [`docs/crud-usecases.md`](docs/crud-usecases.md)
(endpoints). Goal: stay aligned with the schema-driven ecosystem without
over-engineering.

---

## 1. What this is

A schema-driven admin panel. A generator emits **pure TypeScript** under
`src/generated/`; a single **generic CRUD engine** (`src/crud/` + `src/components/datatable/`)
discovers every generated entity at startup (`src/resources/index.ts`) and renders it as
list/detail/form screens. **There is no per-entity hand-written code** — hundreds of
entities run through one engine. You customize an entity with a few small exports in its
user-owned config folder `src/resources/<name>/index.ts` (§4).

**This repo is the generic skeleton.** Never generate an application's contracts into it —
`metaphor schema generate:webapp` targets the consuming app (the product repo that was cloned
from this skeleton), so its `src/generated/` fills and this one stays empty except for the
shared runtime (`src/generated/shared/` + `metaphor.codegen.yaml`). Product branding, ports,
client-regen scripts and sidebar taxonomy also belong in the product repo, never here.

### 1.1 One skeleton, shared by every webapp (MUST)

This repo is **upstream of every webapp cloned from it** (a product repo). They all share one engine, one component library and one set of
features. The skeleton's own layout and design are the **default**, not a uniform look every clone must
wear: a product that brings a different layout or design gets it, through tokens or composition. Every
product's use cases should leave this repo richer. A clone takes updates with
`git fetch skeleton main && git merge skeleton/main`, so:

- **Everything generic lives here**: the CRUD engine, the datatable, the shell and layout, components,
  design tokens and theme, hooks, transport adapters, and the tests of all of them. A clone never keeps a
  generic change of its own.
- **A change or idea that starts in a clone comes here.** Port it as a PR on the skeleton,
  with tests on the shared fixtures (`src/test/fixtures.ts`, never a product's entities), merge it, and the
  clone merges `main` and drops its own copy. A fix found downstream is fixed here first.
- **Stay product-neutral.** No product names, business words, endpoints, branding or menu here. Where a
  product differs, give it an **extension point** it fills in (a descriptor option, a registry, a `set*`
  switch such as `setMenu` or `setTransferPages`), never a fork of the engine in the clone.
- **A new layout is a preset, not a fork.** When a product's design needs a frame the skeleton cannot draw
  (a different sidebar, a header bar, another page structure), build it here as a product-neutral layout
  preset, composed from the shared shell parts (menu registry, search, notifications, person's menu) and
  chosen through an extension point; the skeleton's current frame stays the default preset. The next
  product can then pick it. Add a preset only when tokens and the existing slots cannot express the need,
  and test each preset on the shared fixtures.
- **Look is tokens.** A product's colours, radii, card face and logo stay in its clone, as token values in its
  own brand file (`src/<product>/brand.css`, loaded after `tokens.css`, which a clone never edits;
  [`docs/reference/appearance.md`](docs/reference/appearance.md)) and `set*` calls (`setProductMark`,
  `setStatusTones`, `setStateArt`); they never become a preset.
- **What stays in a clone**: its `src/generated/` contracts, its `src/resources/<name>` configs, screens that
  carry its own business rules, its menu, its branding and its build settings.
- **The test**, before writing anything: "Would a second webapp built from this skeleton want this?" Yes → here.
  Only this product → the clone, through an extension point this repo offers (add the extension point here
  if it is missing).

> Full picture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). New here? Start at the
> **docs hub → [`docs/README.md`](docs/README.md)** (onboarding paths + "I want to X → read this").
> Pointing the admin at Backbone or salt (`VITE_API_FLAVOR`) → [`docs/reference/transport-adapters.md`](docs/reference/transport-adapters.md).
> Giving the engine your menu (`setMenu`) → [`docs/reference/menu-registry.md`](docs/reference/menu-registry.md).
> Words, names and the language (`t`, `setLocale`, `setResourceLabels`, `fieldLabels`, `valueLabels`) → [`docs/reference/i18n.md`](docs/reference/i18n.md).
> Light, dark and the device's own look; colours are tokens with a dark value (`setAppearanceChoice`, `tokens.css`) → [`docs/reference/appearance.md`](docs/reference/appearance.md).
> Building a feature → [`docs/guides/building-features.md`](docs/guides/building-features.md).

---

## 2. Mental model (MUST understand)

- **Schema = Single Source of Truth.** All domain types, validation, DTOs, and contracts
  originate in the upstream schema. The OpenAPI spec is **derived** from it, not a parallel
  source — don't create a second source of truth for types.
- **Genotype → phenotype.** The schema (genotype) is identical across targets (Rust BE,
  KMP mobile, this webapp). Its expression (phenotype) **differs per runtime and should**:
  generated domain/validation/DTOs/ports have full parity; the runtime layer (React hooks,
  Mantine UI, TanStack Query/Table, routing) is hand-written and idiomatic. Do **not** make
  a React hook mirror an Axum handler or a KMP ViewModel for "uniformity".
- **Generated TS is pure** — Zod + relative imports + `@/generated` only. No React, Mantine,
  TanStack, or ky. Enforced by `src/__tests__/generated-purity.test.ts`.
- **The webapp composes generated artifacts** (import + composition); it does not rewrite
  them.

---

## 3. Hard rules for generated files

1. **Never hand-edit generated files** — anything under `src/generated/<module>/{domain,
   application,infrastructure}` or `src/generated/shared/`. Edits are wiped on the next
   `pnpm schema:gen`.
2. **No exception.** The `// <<< CUSTOM … // END CUSTOM` block at the bottom of a
   `src/generated/<module>/domain/entity/<Entity>.schema.ts` is retired (ADR-0031 in metaphora's
   handbook): per-entity webapp config goes in `src/resources/<name>/` (§4). An existing block is
   still read as a fallback until it is moved; never add to one.
3. To change generated **logic or types**, change the **schema** and run `pnpm schema:gen`.
   Regen is idempotent (output depends only on the schema).
4. **Extend by composition** in `user_owned` code (`src/crud`, `src/components`, …) that
   imports from `@/generated`. TS has no partial classes — never patch generated code to
   extend it.

---

## 4. Customizing an entity (the recipe)

This is how you "use the generated files." Author any of these optional exports in the entity's
**user-owned config folder** `src/resources/<resource-name>/index.ts` (folder name = the resource's
kebab-case route key; example, `product`):

```ts
// src/resources/product/index.ts
import { productSchema } from "@/generated/backbone/domain/entity/Product.schema";

// Re-export the schema this config customizes (used by `.pick()` + the guard tests).
export const schema = productSchema;

// Default LIST columns (every other column starts hidden, still toggleable)
export const listSchema = schema.pick({ name: true, price: true });

// Direct list editing is ON by default for every patchable field. Take fields
// back out here, name the cells that edit (all a webapp under `setListEditing("named")`
// edits), and override how a field is edited in `editors`.
export const readOnlyFields = ["posted_total"] as const;
export const cellFields = ["price", "qty"] as const;
export const editors = {
  spec: { mode: "dialog", input: "json" }, // too big for a cell → modal
  swatch: "color", // pin a form input (dialog renders it)
  qty: { component: QtyStepperCell }, // own the interaction entirely
} as const;

// Show a label column instead of the raw FK uuid. A relation the module declares
// hydrates via ?include=; any other resolves in the webapp (records read by id,
// raw id when the reader lacks the target's permission).
export const includes = [
  { name: "category", fk: "category_id", resource: "category", label: "name" },
] as const;
```

| Export                                                                                           | Drives (`descriptor.*`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Absent → default                                                                                       |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `listSchema` (Zod `.pick()`)                                                                     | `listFields` — default list columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | all columns shown                                                                                      |
| `readOnlyFields` (`string[]`)                                                                    | `readOnlyFields` — cells kept read-only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | **every patchable field is editable**                                                                  |
| `editSchema` (Zod `.pick()`)                                                                     | `editableFields` — an explicit whitelist that replaces the default edit policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | every patchable field                                                                                  |
| `cellFields` (`string[]`)                                                                        | `cellFields` — the list cells that edit in place; only these under `setListEditing("named")` ([cell-editors](docs/reference/cell-editors.md)); the record page is unaffected                                                                                                                                                                                                                                                                                                                                                                                                                                                 | every editable field (`"all"`), none (`"named"`)                                                       |
| `editors` (`Record<field, token \| {mode,input,component}>`)                                     | `editors` — per-field edit mode / pinned input / custom editor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | in-row editor for the field's kind; dialog for `json`                                                  |
| `includes` (`{name,fk,resource,label}[]`)                                                        | `includes` — reference label columns: `?include=` where the module declares the relation, else resolved client-side by id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | raw FK uuid                                                                                            |
| `formats` (`Record<field, token \| fn>`)                                                         | `formats` — list-cell display formatting; non-field key → virtual column; a function may return a node, drawn as it is (for the status field, it replaces the pill)                                                                                                                                                                                                                                                                                                                                                                                                                                                          | name/kind heuristic                                                                                    |
| `fieldGroups` (`{title, fields[]}[]`)                                                            | `groups` — form `<Fieldset>` sections + per-field input token                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | flat grid                                                                                              |
| `labelField` (`string`)                                                                          | `labelField` — the field that names a record when the name/title/code heuristic lands on nothing useful                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | first of `name`, `title`, `label`, `code`, `slug`, `email`, `full_name`, else the first string field   |
| `identity` (`{title?, subtitle?, tag?, status?, statusWord?, marks?, image?, imageShape?, avatar?, fields?}`) | `identity` — how a record is named on screen: title and subtitle functions, the field the status pill reads (`false` for none), `statusWord(row)` for a status whose words depend on more than its value, its picture (`image` URL or null, `wide` shape, or a person's `avatar`), `marks` under the name on the list, and the fields title and subtitle read, which the list does not repeat as columns                                                                                                                                                                                                                                                                                               | derived from the schema; no picture; the fields found by calling title and subtitle on an empty record |
| `lifecycle` (`{field, states?, terminal?, sequence?}`)                                           | `lifecycle` — the status field only the service's verbs move; read-only on every generic surface. `sequence: true` when its states follow one another (an order), drawn as the record's road; without it the states are conditions and no road is drawn                                                                                                                                                                                                                                                                                                                                                                      | none                                                                                                   |
| `actions` (`RecordAction[]`)                                                                     | `actions` — what a person can do to one record: a verb call, a screen to open, or a function (`run(row, input)`, handed `input = { reason, values }` off the dialog, for a download or a call the product makes itself), gated by `from`/`when`, with optional confirm, reason (`reasons` chips), `confirmPhrase(row)` (words typed before a move that cannot be undone; record dialog only) and input fields (`defaultValue`, `defaults(row)`, `hint(values,row)`, `check(values,row)`); `inMenu: true` also puts it in a list row's ⋮ menu. Only the moves that can run now are drawn. `role`: `forward` (the one filled pill, and a list row's next move), `neutral` (default, outline), `danger` (outline, always confirms, red only in the dialog) | none                                                                                                   |
| `bulkActions` (`BulkAction[]`)                                                                   | `bulkActions` — moves on the rows selected on the list, from its selection bar: one verb call per row (`each`), one call for all (`batch`) or a function (`run`), or the move's own `dialog` (a component handed the rows it applies to, for a preview the generic dialog cannot draw: `BulkAdjustDialog` changes figures with a before and after per row), gated by `from`/`when` per row, with the same confirm, reason (and `reasons` chips), fields, `defaults`, `hint` and `check(values, rows)` as an action. An `actions` entry joins the bar with `bulk: true`. A list with nothing for a selection to do draws no tick boxes                                                                                                                                                                                  | the generic edit and delete, where the service can batch them                                          |
| `search` (`false`)                                                                               | `search` — `false` for a resource whose service has no search: its list draws no search box or "/" key, the palette and the record page's neighbours skip it                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | searchable                                                                                             |
| `history` (`boolean`)                                                                            | `history` — `false` hides the record page's History tab, its context section and its change marks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | shown                                                                                                  |
| `ownScreen` (`true`)                                                                             | none — the product draws this entity on screens of its own: no resource is built, so no menu entry, list or record route                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | a resource is built                                                                                    |
| `createLabel` (`string`)                                                                         | `createLabel` — the words of the list's create button, a message key or plain text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | "New {noun}"                                                                                           |
| `keepEmpty` (`string[]`)                                                                         | `keepEmpty` — list columns drawn even when every row on the page leaves them empty; any other empty column is left out (and offered in the column picker)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | empty columns left out                                                                                 |
| `writes` (`"full" \| "verbs-only" \| "readonly"`)                                                | `writes` — which generic writes the service accepts; `verbs-only` leaves a record changing only through its `actions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `"full"`                                                                                               |
| `related` (`string[]`)                                                                           | `related` — the child collections offered on a record, as `"child-key"` or `"child-key:fk_field"`, in order                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | every collection the schema derives                                                                    |
| `icon` (`Component`)                                                                             | `icon` — the resource's icon in the menu, the search and the record panel's tabs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | an icon read from its name (`iconForResource`)                                                         |
| `context` (`string[]`)                                                                           | `context` — the sections of the pane beside a record, in order: `approval`, `lifecycle`, `refs`, `children`, `history`, or a `contextSections` key                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `approval`, `refs`, `children`, `history`                                                              |
| `contextSections` (`Record<token, Component>`)                                                   | `contextSections` — context-pane sections this resource authors itself                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | none                                                                                                   |
| `tree` (`string \| false`)                                                                       | `tree` — the field that hangs a record under another of its kind when the `parent…_id` rule misses it; `false` for none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `parent…_id` rule                                                                                      |
| `fieldLabels` (`{ [lang]: { [field]: string } }`)                                                | `fieldLabels` — each field's name per language (`{ id: { price_amount: "Harga" } }`): list headers, filters, the record, form labels, the palette                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | the field's name read as words (`humanize`)                                                            |
| `valueLabels` (`{ [lang]: { [field]: { [value]: string } } }`)                                   | `valueLabels` — each enum value per language (`{ id: { status: { pending_payment: "Menunggu pembayaran" } } }`): cells, filter tabs, status pills, the record band                                                                                                                                                                                                                                                                                                                                                                                                                                                           | the value read as words (`valueLabel`); a state keeps its tone                                         |
| `tabs` (`{ items: {id, label, where?, attention?, sort?}[], counts? }`)                          | `tabs` — status tabs over the list, each a named filter, counted within the search and filters; the chosen one in `?tab=`; a tab's `sort` is its order until the reader picks one (a queue oldest first)                                                                                                                                                                                                                                                                                                                                                                                                                     | one tab per status value, counted                                                                      |
| `defaultTab` (`string`)                                                                          | `defaultTab` — the tab the list opens on when it holds rows, else the first tab; `?tab=` always wins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | the first tab                                                                                          |
| `filters` (`{ field, label?, control?, relation?, single?, choices? }[]`)                        | `filters` — named filters: the first 3 in the toolbar, the rest behind "More filters", a bottom sheet on a phone; `choices` reads an enum's values from the service                                                                                                                                                                                                                                                                                                                                                                                                                                                          | the list's enum and date fields                                                                        |
| `where` (`{ field, op, value }[]`)                                                               | `where` — conditions every read of the list carries (rows, tab counts, status counts): the slice of a shared entity this resource lists; never a chip, never cleared                                                                                                                                                                                                                                                                                                                                                                                                                                                         | the whole entity                                                                                       |
| `enrich` (`(rows) => Promise<{ [id]: facts }>`)                                                  | `enrich` — facts a row reads from elsewhere (a batch's product), read once per page and merged into each row by id before its title, picture and cells; the record page and panel read them too                                                                                                                                                                                                                                                                                                                                                                                                                              | the rows as the service sends them                                                                     |
| `nested` (`NestedRows`)                                                                          | `nested` — rows drawn under each row (a product's variants): `of`, `key`, `title`, `sub`, `tag` (words or a node), `shown` before "Show N more", and `columns` they share, each a column of their own (`nested:<id>`) or one the row already has (`column`), with `child(child, row)` and optional in-cell `edit`; never selectable ([resource-descriptor](docs/reference/resource-descriptor.md#rows-under-a-row-nested))                                                                                                                                                                                                   | none                                                                                                   |
| `bulkEdit` (`ComponentType<BulkEditProps>`)                                                      | `bulkEdit` — the resource's own dialog for "Edit selected" (a reference or a list of them, a change that reaches the rows' children, a batch route of its own), handed the selected rows; `onApplied` clears the selection and reads the list again                                                                                                                                                                                                                                                                                                                                                                          | the generic one-scalar-field dialog (`PATCH {resource}/bulk`)                                          |
| `emptyHint` (`string`)                                                                           | `emptyHint` — one line under an empty list's sentence saying what the list is for, beside the create button (a message key or plain text)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | none                                                                                                   |
| `nextMove` (`"outline" \| "lead"`)                                                               | `nextMove` — how this list draws a row's next move: `lead` fills it (the list's one obvious step), `outline` keeps an outline button; only the look changes, the move, its permission and its confirm are the same                                                                                                                                                                                                                                                                                                                                                                                                                         | `setListLook({ nextMove })`, itself `outline`                                                          |
| `defaultSort` (`{ field, dir }`)                                                                 | `defaultSort` — the order the list opens in                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | newest first on the list's own date                                                                    |
| `sorts` (`{ id, label, field, dir }[]`)                                                          | `sorts` — the named orders of the "Sort: …" control                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | newest, oldest, A–Z, Z–A                                                                               |
| `views` (`("table" \| "tree" \| "board" \| "calendar" \| "timeline")[]`)                         | `views` — the ways the list can be read                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | table, plus tree for a hierarchy                                                                       |
| `treeFacts` (`(row, children) => string \| undefined`)                                           | `treeFacts` — the words at a tree row's end in the resource's terms ("412 products · 31 sub"); the tree opens on its top level, remembers what was opened, and the list's search narrows it                                                                                                                                                                                                                                                                                                                                                                                                                                  | "{n} under it"                                                                                         |
| `addChildLabel` (`string`)                                                                       | `addChildLabel` — the words of a tree row's "Add child" menu item ("Add subcategory"), a message key or plain text; the item opens the create form with the parent set (`?parent=<id>`)                                                                                                                                                                                                                                                                                                                                                                                                                                      | "Add child"                                                                                            |
| `notice` (`Component`)                                                                           | `notice` — a calm line of the resource's own over the list (a suggestion its rows lead to); renders nothing when nothing applies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | none                                                                                                   |
| `rawFields` (`string[]`)                                                                         | `rawFields` — technical fields shown anyway                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `*_id` without a label, `version` and morph types stay hidden                                          |
| `columnPriority` (`{ [columnId]: 1 \| 2 \| 3 }`)                                                 | `columnPriority` — which list columns give way first when the list is short of room (1 stays longest); a nested column as `nested:<id>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | read off each column's kind: status and money 1, dates, long text and raw keys 3                       |
| `editor` (`{ create?, edit?(id) }`)                                                              | `editor` — a screen of the resource's own that creates and edits a record: a row opens it, a "Quick look" button keeps the side panel, the record page goes on to it, and "New …" opens `create` even for a verbs-only resource                                                                                                                                                                                                                                                                                                                                                                                              | the generic form; a row opens the side panel                                                           |
| `formIn` (`"page" \| "dialog"`)                                                                  | `formIn` — where the generic form opens: its own page, or a dialog over the list for a record of a few fields ("New …" and a row both open it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | its own page                                                                                           |
| `creates` (`false`)                                                                              | `creates` — the resource takes no create from the generic screens: no "New …", Duplicate, "Add child", quick create or create screen; its records come from elsewhere or its service refuses a new one                                                                                                                                                                                                                                                                                                                                                                                                                       | records are created as usual                                                                           |
| `deletes` (`false`)                                                                              | `deletes` — the resource takes no delete from the generic screens: no Delete on a row, the record or a selection, and no delete for good; its service refuses one or a delete would undo more than the record                                                                                                                                                                                                                                                                                                                                                                                                                | records are deleted as usual                                                                           |
| `edits` (`false`)                                                                                | `edits` — the resource takes no change from the generic screens: no edit form or Edit on a row or the record, no edit in a list cell or the side panel, no bulk edit; delete, bulk delete, trash, restore and delete for good stay; its records are kept as written                                                                                                                                                                                                                                                                                                                                                          | records are changed as usual                                                                           |
| `derived` (`{ [field]: { from, style? } }`)                                                      | `derived` — fields a new record's form fills in from another until the person types one (`code` from `label`, `snake`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | a `slug` from the name, title or label                                                                 |
| `patchMethod` (`"put"`)                                                                          | `patchMethod` — a service with no PATCH whose PUT takes only the fields sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | PATCH                                                                                                  |

Tabs, filters, sorts, views and hidden raw fields: [`docs/reference/list-tabs-filters.md`](docs/reference/list-tabs-filters.md).
Pictures in the name cell, columns that fit the list's own width, two-line headers and phone rows:
[`docs/reference/list-anatomy.md`](docs/reference/list-anatomy.md).
The list's condition builder (WHERE/AND) is off by default; `setAdvancedFilters(true)` brings it back.
A column's header menu offers a filter on every column; `setColumnFilters("named")` keeps it to the columns a
resource marks `columns: [{ field, filterable: true }]`, for a service that refuses filters it was not told about.

The two display knobs resolve through string-token registries: list cells via `formatTokens.tsx`
([`docs/reference/format-tokens.md`](docs/reference/format-tokens.md)), form inputs via
`inputTokens.tsx` ([`docs/reference/input-tokens.md`](docs/reference/input-tokens.md)); authoring
guide [`docs/guides/grouped-form-fields.md`](docs/guides/grouped-form-fields.md).

`src/resources/index.ts` reads these automatically; no registration step. The folder is
**user-owned** (never touched by `pnpm schema:gen`). The legacy location — these same exports as
`<entity>ListSchema`/`<entity>FieldGroups`/… inside the generated schema's `// <<< CUSTOM` block —
still works as a **fallback**, but new config goes in `src/resources/<name>/`. Notes: a relation's
`label` is **camelCase** because hydrated `?include=` objects skip the casing bridge (see
ARCHITECTURE §4). Everything not listed in `listSchema` is still reachable via "Manage columns".
For anything beyond these knobs, the same folder can export `columns` (a hand-rendered list cell; `control: true`
keeps a switch or link it draws on every phone card, [list-anatomy §6](docs/reference/list-anatomy.md#6-phone-rows); `defaultHidden: true` offers a column in "Choose columns" and leaves it off until ticked, listed in `listSchema` or not)
and `fields` (a form field with its own input, `options` that make a text field a choice, a `hint`, and `when` to draw it only for some answers; a `json` field is drawn once it names an `input`); a `formats` key that names no field is a column of the resource's own; a screen that is not one entity's list is a route in `src/router.tsx` — see [`docs/guides/custom-screens.md`](docs/guides/custom-screens.md).

---

## 5. Architecture principles (apply idiomatically, not as backend OOP)

- **SRP** — fetching lives in `src/crud/hooks.ts` (TanStack Query); presentation in
  `columns.tsx` / pages / `CrudForm`. One module, one job.
- **OCP** — extend via data/contract, not edits: `DataTable` via `ColumnDef`, an entity via
  its `src/resources/<name>/` config — never by forking the engine per entity.
- **DIP (React flavor)** — features depend on the `api`/`generated` ports, never on `ky`
  directly. DIP here = hooks/composition/context, **not** a DI container.
- **DDD strategic** — ubiquitous language comes from the schema (entity names and fields
  are identical across targets). Tactical entities/invariants live in the
  generated layer / Rust; the webapp consumes generated DTOs as-is — no manual
  DTO→rich-entity mapping.
- **TanStack Query is the native data adapter** — it already owns caching/dedup/invalidation/
  retry. Compose hooks over the generated ports; do **not** add a hand-written
  repository/use-case layer (the generated `application/` layer exists for parity and the
  webapp deliberately bypasses it — ARCHITECTURE §2).
- **Zod from the schema** is a pure win — use it directly in `zodResolver`; `.extend()` only
  for UI-only needs.

---

## 6. Import & layering rules

- `src/crud/*`, `src/components/*`, `src/data/*`, `src/menu/*`, `src/shell/*`, `src/auth/*`, `src/features/*` may import `src/lib/*` and
  `@/generated/*`. **Forbidden** to import `ky`/transport directly — go through `src/lib/api`.
- `@/generated/*` is **one-way**: it must never import from app code (`crud`, `components`, `data`, `menu`,
  `shell`, `features`, `resources`). Keep generated code framework-free.
- Pure logic (introspection, coercion, query-param mapping) stays React/Mantine/TanStack-free
  and unit-testable.

---

## 7. Stack (reference)

Vite · React 19 · TypeScript · Mantine v9 (CSS Modules) · TanStack Query (+ persist-client →
IndexedDB) · TanStack Table (headless + Mantine) · React Hook Form + Zod · TanStack Router
(guarded) · Zustand · ky · vite-plugin-pwa · Leaflet (react-leaflet) · Biome · Sentry. (No
`openapi-typescript` — types come from the schema generator, one path.)

**Offline (read-only in the engine):** the query cache persists to IndexedDB (+ a PWA app shell) for
_viewing_; every mutation the CRUD engine makes passes the `online()` guard in `src/crud/hooks.ts` (rejects with
`OfflineError` offline). The session restores from a cached profile on an offline reload and
re-validates on reconnect (`src/auth/AuthProvider.tsx` + `tokenStore`). The engine has no outbox and no
optimistic sync. A screen whose work is done in the field opts in to the **offline queue**
(`src/lib/offline/queue`, [`docs/reference/offline-queue.md`](docs/reference/offline-queue.md)): it keeps the
person's moves on the device, sends them in order when the signal is back, and drops them after a retention period
or when a product discards them. Nothing in the engine uses it.

**Form inputs:** `src/components/form/` carries a library of specialized RHF inputs (currency,
email, phone, url, rating, percentage, OTP, color, cron, image-upload, rich text, …). Long-form
body copy (`body_html`, a long `body`/`content`) gets a toolbar-less tiptap editor, which stores HTML and is
deliberately kept off the capped `description` columns. The engine
auto-wires them by field name via the ordered rules table in `src/crud/domainFieldInputs.tsx` —
a parameterized registry; edit/extend that table (or a `descriptor.fields[].input` override) to
add or localize inputs. Currency/number/date formatting is locale-driven via `src/lib/config.ts`
(VITE_LOCALE / VITE_CURRENCY).

Reference Mantine: https://mantine.dev/llms.txt"

---

## 8. Anti-patterns (reject in BOTH directions)

**Over-engineering / wrong layer:**

- Creating a `src/features/<entity>/` folder (or `<entity>.gen.ts`, per-entity `api.ts`) for
  a CRUD entity. The engine already renders it — customize via its `src/resources/<name>/` config
  instead. `src/features/` is only `auth` / `home` / `not-found`.
- Hand-editing a generated file, CUSTOM markers included (config goes in `src/resources/<name>/`).
- A manual repository/use-case class or DTO→rich-entity mapping wrapping TanStack Query; a DI
  container.

**Forcing runtime parity:**

- Making React hooks/components mirror Axum/KMP structure for "uniformity".
- A generator emitting framework-coupled TS.

Litmus test: abstraction should appear because the schema/domain expresses it or the
generator produces it — not because a pattern was installed as ritual.

---

## 9. Commands

Node 22.22.2 or newer, which `.nvmrc` pins and `engines.node` enforces (`.npmrc` sets `engine-strict`, so an
older runtime is refused at install with a readable message). The test toolchain needs it: on an older Node
the suite fails to boot, which reads like product breakage and is not.

```bash
pnpm dev            # vite dev server
pnpm schema:gen     # regen contracts from the schema (metaphor schema generate:webapp backbone --output backbone-webapp)
pnpm lint           # Biome (ignores src/generated)
pnpm test           # Vitest (incl. the generated-purity guard)
pnpm build          # tsc --noEmit + vite build
```

---

## 10. API documentation (check endpoints BEFORE reading service source)

When you need to know what endpoints the backend exposes, check the live OpenAPI/Swagger spec
**first** — it's the derived contract and faster than grepping the service repo. Only drop into
the service source if the spec doesn't answer the question.

Served by **Swagger UI**, behind the optional `openapi` cargo feature (default port `3000`):

| URL                                          | What                                                           |
| -------------------------------------------- | -------------------------------------------------------------- |
| **http://localhost:3000/swagger-ui**         | ← **open this** — Swagger UI, with a spec dropdown (top-right) |
| `http://localhost:3000/api-docs/custom.json` | typed custom-endpoint spec (raw JSON)                          |
| `http://localhost:3000/api-docs/crud.json`   | generated CRUD spec (raw JSON)                                 |

> **Note:** `/api-docs` on its own is **not** a route (it 404s) — there's no index page there.
> Open `/swagger-ui`, or fetch one of the two `.json` specs directly.

## Rules

- **MUST** read and follow the target repo's own `CLAUDE.md` when working across repos — before editing in another repo, read its rules; the more local `CLAUDE.md` always wins.
- **MUST** run the workspace's chaos gate when a change here is part of a business-flow-level change (new/changed end-to-end flow, new external dependency) — see the workspace's `docs/chaos/README.md` where it defines one; the webapp has no runtime of its own, so the gate runs at the composing service. Frontend-only cosmetics, docs-only, tests-only, and behavior-identical refactors are exempt.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
