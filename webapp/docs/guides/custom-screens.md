# Custom screens & escape hatches

**Goal:** go beyond the config knobs when an entity needs bespoke rendering — and know where a
screen that is not one entity's list goes.

Reach for these in order; the smallest hatch that solves the problem wins. The config knobs
([building-features](building-features.md), CLAUDE.md §4) cover most cases.

Everything below lives in the entity's own config folder, `src/resources/<name>/index.ts`, which
`src/crud/buildResources.ts` reads into the descriptor. There is no second place to register an
override.

## 1. A list cell rendered by hand

First try `formats`: a function formatter may return JSX (a badge, a link), and a non-field key
adds a virtual column ([format-tokens](../reference/format-tokens.md)).

When the cell needs more than a formatter — its own header, sorting or filtering rules — export
`columns`:

```ts
// src/resources/product/index.ts
export const columns = [
  { field: "status", cell: (row) => <StatusBadge value={row.status} />, sortable: false },
];
```

A custom cell wins over the default presenter **and** over inline editing (it is never made
editable). Other `ColumnOverride` knobs: `header`, `hidden`, `sortable`, `filterable`,
`defaultHidden` (`src/crud/types.ts`). To change only how a cell is _edited_, use `editors`
instead (`editors.qty = { component: QtyStepperCell }`).

## 2. A form field with its own input

First try `fieldGroups` with an input token ([input-tokens](../reference/input-tokens.md)) or the
name-based rules in `src/crud/domainFieldInputs.tsx`. When the input needs runtime props (options
read from elsewhere, a picker of its own), export `fields`:

```ts
export const fields = [{ field: "metadata", input: MetadataEditor }];
```

The input receives `{ control, name, label, meta, disabled, options, relation }`; see
[forms-and-detail §custom-field-input](forms-and-detail.md#custom-field-input).

## 3. More beside a record

A record's own verbs are `actions` (`RecordAction`, `src/crud/types.ts`). An action that needs facts
before it runs lists them as `fields`, or hands over the Zod object that states them as `schema`:
the form and the pre-flight check are then derived from it (`src/crud/actionSchema.ts`), so what the
form accepts and what the call accepts cannot drift. A server that finishes the work after it answers
(a queued listener updates the row later) is served by `settle`: the state the record is in once the
command has run, shown at once and read again with growing gaps until the server agrees
(`src/crud/settling.ts`), so the row does not offer the same command twice. For example:

```ts
actions: [
  {
    id: "confirm-transfer",
    label: "Confirm transfer",
    when: (row) => row.status === "pending",
    verb: { path: (row) => `api/v1/admin/payments/payments/${row.id}/confirm-transfer` },
    schema: z.object({ reference: z.string().min(3) }),
    settle: () => ({ status: "paid" }),
    done: "Transfer confirmed.",
  },
];
```

A record's own verbs are `actions`; what sits in the pane beside it is `context` and
`contextSections` (a component of your own under a token the `context` list names); which child
collections it offers is `related`. All three are config exports read by the record screen.

## 4. A screen that is not one entity's list

A desk, a board, a report, a wizard: these are screens of an app, not overrides of a resource.

- Add a route in `src/router.tsx` under the protected shell and a menu entry if it should be
  reachable from the sidebar: an item with a `to` path (a group's `screens` in `menuGroups.data.ts`,
  or an item in a menu you give `setMenu`; [menu-registry](../reference/menu-registry.md)). Compose the engine rather than re-implementing it:
  `src/crud/hooks.ts` for reads and writes, `useVerbCall` / `useVerbMutation`
  (`src/crud/verbCall.ts`) for a module's verbs, `RecordSurface` or `DataTable` for lists, and
  `useAppContext()` (`src/shell/context.ts`) for which app, resource and record the URL names.
- Build the screen from the shared page, card, state and input parts (`@/components/shared`,
  [shared-parts](../reference/shared-parts.md)), so it looks like the engine's.
- A product with several front ends (staff, self-service) keeps each in its own folder with its own
  entry, router and shell, composing the same engine; the engine imports none of them.

`src/features/` holds only `auth` and `not-found`. Do **not** create a folder per CRUD entity — the
engine renders it, and its `src/resources/<name>/` config tunes it.

## Decision guide

| Need                                                                     | Hatch                                                    |
| ------------------------------------------------------------------------ | -------------------------------------------------------- |
| Default columns, inline edit, relation labels, formatting, form sections | config knobs ([building-features](building-features.md)) |
| One list cell rendered specially                                         | `formats` function, else `columns[].cell`                |
| One cell edited specially                                                | `editors.<field>.component`                              |
| One form field with a special input                                      | `fieldGroups` input token, else `fields[].input`         |
| What a record offers and shows beside it                                 | `actions`, `related`, `context` / `contextSections`      |
| A tab of a record that is not a related resource                         | `recordTabs`                                             |
| A table over one endpoint the service pages, sorts and searches          | `ServerTable` (`useServerTable` for your own) |
| A screen that is not one entity's list                                   | a route in `src/router.tsx` composing the engine         |
