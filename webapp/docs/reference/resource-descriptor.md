# Reference: ResourceDescriptor

The per-entity config the engine renders from (`src/crud/types.ts`). Fields are sourced three ways:
**auto** (derived from the generated schema), **config** (the five Tier-1 knobs you author in
`src/resources/<name>/index.ts` — see [building-features](../guides/building-features.md)), and
**override** (exported from the resource's config folder — [custom-screens](../guides/custom-screens.md)).

| Field             | Type                                                             | Default                                                                | Source                     | Notes                                                                                                                                                                                      |
| ----------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`            | `string`                                                         | —                                                                      | auto                       | Route + registry key (kebab-case, e.g. `product`).                                                                                                                                         |
| `label`           | `{ singular, plural }`                                           | from `name`                                                            | auto                       | UI titles.                                                                                                                                                                                 |
| `repository`      | `() => CrudRepository`                                           | —                                                                      | auto                       | Data port (`get<Entity>Repository()`). Required — no repo → not a resource.                                                                                                                |
| `service`         | `() => CrudService`                                              | —                                                                      | auto                       | Batch + soft-delete ops (`get<Entity>ApiClient()`). Optional.                                                                                                                              |
| `schema`          | `{ create, update, entity? }`                                    | —                                                                      | auto                       | Generated Zod schemas.                                                                                                                                                                     |
| `idField`         | `keyof T`                                                        | `"id"`                                                                 | auto                       | Primary key.                                                                                                                                                                               |
| `labelField`      | `keyof T`                                                        | first of name/title/label/…                                            | auto                       | Title field for detail/breadcrumb.                                                                                                                                                         |
| `listFields`      | `(keyof T)[]`                                                    | —                                                                      | config (`listSchema`)      | Default-visible list columns. Absent → all shown. [building-features §1](../guides/building-features.md#1-default-list-columns)                                                            |
| `editableFields`  | `(keyof T)[]`                                                    | —                                                                      | config (`editSchema`)      | Inline-editable cells. Absent → read-only. [§2](../guides/building-features.md#2-inline-editable-cells)                                                                                    |
| `includes`        | `IncludeConfig[]`                                                | —                                                                      | config (`includes`)        | Reference label columns. Absent → raw FK uuid. [§3](../guides/building-features.md#3-reference-relation-columns)                                                                           |
| `formats`         | `Record<string, CellFormat>`                                     | —                                                                      | config (`formats`)         | List-cell display formatting (token or fn); a non-field key = virtual column. [format-tokens](format-tokens.md)                                                                            |
| `groups`          | `FieldGroup[]`                                                   | —                                                                      | config (`fieldGroups`)     | Form `<Fieldset>` sections + per-field input token. Absent → flat grid. [grouped-form-fields](../guides/grouped-form-fields.md)                                                            |
| `search`          | `(keyof T)[] \| false`                                           | `[labelField]`                                                         | override (`search`)        | Fields the `?search=` box targets. `false` for a resource whose service has no search: no search box on its list (below).                                                                  |
| `permissions`     | `{ read?, create?, update?, delete?, restore?, purge?, write? }` | `<entity>:read`, `:create`, `:update`, `:delete`, `:restore`, `:purge` | config (`permissions`)     | UX gating (menu, route, buttons, cells, bulk moves). [permissions](../guides/permissions-and-navigation.md)                                                                                |
| `columns`         | `ColumnOverride[]`                                               | —                                                                      | override                   | Per-column tweaks (custom `cell`, `header`, `hidden`, `sortable`, `filterable`, `defaultHidden`, `control` and `phone` for a phone card: [list-anatomy §6](list-anatomy.md#6-phone-rows)). |
| `fields`          | `FieldOverride[]`                                                | —                                                                      | override                   | Per-field form tweaks (`label`, `hidden`, `input`, `options`, `relation`).                                                                                                                 |
| `dateFilterField` | `string`                                                         | `"created_at"`                                                         | override                   | Target of the date-range filter.                                                                                                                                                           |
| `detail`          | `{ tabs: DetailTab[] }`                                          | —                                                                      | override                   | Detail-page tabs (related list or custom component).                                                                                                                                       |
| `icon`            | `ComponentType`                                                  | —                                                                      | override                   | Nav icon.                                                                                                                                                                                  |
| `nav`             | `boolean`                                                        | `true`                                                                 | override                   | Show in sidebar.                                                                                                                                                                           |
| `editor`          | `RecordEditor`                                                   | —                                                                      | override (`editor`)        | A screen of the resource's own that creates and edits a record (below). Absent → the generic form and the side panel.                                                                      |
| `formIn`          | `"page" \| "dialog"`                                             | `"page"`                                                               | override (`formIn`)        | Where the generic form opens: its own page, or a dialog over the list for a record of a few fields (below).                                                                                |
| `creates`         | `false`                                                          | records are created as usual                                           | override (`creates`)       | The resource takes no create from the generic screens: no "New …", Duplicate, "Add child" or create screen (below).                                                                        |
| `deletes`         | `false`                                                          | records are deleted as usual                                           | override (`deletes`)       | The resource takes no delete from the generic screens: no Delete on a row, the record or a selection (below).                                                                              |
| `edits`           | `false`                                                          | records are changed as usual                                           | override (`edits`)         | The resource takes no change from the generic screens: no edit form, cell edit or bulk edit; delete, trash and restore stay (below).                                                       |
| `reorder`         | `ReorderSpec`                                                    | —                                                                      | override (`reorder`)       | Records keep a place in a number field and are put in order by dragging, in the list's "Reorder" mode (below).                                                                             |
| `where`           | `ListTabCondition[]`                                             | —                                                                      | override (`where`)         | Conditions every read of the list carries: the slice of a shared entity this resource lists (below).                                                                                       |
| `enrich`          | `(rows) => Promise<facts>`                                       | —                                                                      | override (`enrich`)        | Facts a row reads from elsewhere to be named and drawn, merged in by row id on the list, the record and the panel (below).                                                                 |
| `emptyHint`       | `string`                                                         | —                                                                      | override (`emptyHint`)     | One line under an empty list's sentence saying what the list is for, beside its create button.                                                                                             |
| `nextMove`        | `"outline" \| "lead"`                                            | the product's list look (`outline`)                                    | override (`nextMove`)      | How the list draws a row's next move: `lead` fills it, `outline` keeps an outline button. See list-anatomy 2b.                                                                             |
| `bulkActions`     | `BulkAction[]`                                                   | —                                                                      | override (`bulkActions`)   | Moves that run on the rows selected on the list, from its selection bar (below).                                                                                                           |
| `history`         | `boolean`                                                        | shown                                                                  | override (`history`)       | `false` hides the record page's History tab, its history section in the context pane and its change marks (below).                                                                         |
| `addChildLabel`   | `string`                                                         | `Add child`                                                            | override (`addChildLabel`) | The words of a tree row's "Add child" menu item, a message key or plain text ("Add subcategory"); see [list-tabs-filters](list-tabs-filters.md) section 5.                                 |
| `createLabel`     | `string`                                                         | `New {noun}`                                                           | override (`createLabel`)   | The words of the list's create button, a message key or plain text ("Add a product").                                                                                                      |
| `keepEmpty`       | `string[]`                                                       | —                                                                      | override (`keepEmpty`)     | List columns kept even when every row on the page leaves them empty (below).                                                                                                               |

## A screen of its own: `editor`

A record too rich for the generic form (one with variants, photos and options) is created and edited on a screen
the product writes itself. The resource names that screen once, and the engine sends people there:

```ts
// src/resources/<name>/index.ts
export const editor = {
  create: "/shop/gadget/new",
  edit: (id: string) => `/shop/gadget/${id}/edit`,
};
```

- **`edit`**: a click on a list row opens the screen (the tree, board, calendar and timeline views too). A small
  "Quick look" / "Lihat sekilas" button before each row's menu keeps the side panel one click away (only where the
  panel can stand beside the list, from 48em of window width; on a phone the button is not drawn), and the
  row's menu offers Edit to the screen. The record page (`/<app>/<resource>/<id>`) sends its reader on to the
  screen, so one record has one page.
- **`create`**: the list offers "New …" and opens the screen, even for a resource that takes no generic writes
  (`writes: "verbs-only"`).
- Both are app paths. The product's router serves them (`src/router.tsx`); a static path such as
  `/shop/gadget/new` is matched before the engine's `/$appId/$resourceId/new`.

## A few fields in a dialog: `formIn`

A record of two or three fields (a saved reply, a tag) needs no page of its own. Its list makes and changes it in a
dialog instead:

```ts
// src/resources/<name>/index.ts
export const formIn = "dialog";
```

"New …" opens an empty dialog and a row opens the record's own; the address stays the list's. The fields are the
generic form's (`CrudForm`), validated the same way; a change sends only the fields that were edited (a PATCH), and
a refusal that names fields is put on them. Another screen opens the same dialog with `RecordFormDialog`
(`src/crud/RecordFormDialog.tsx`): `<RecordFormDialog resource="snippet" opened onClose={…} onSaved={(row) => …} />`,
with `id` to change a record. An `editor` screen, where named, wins over the dialog.

## Records made elsewhere: `creates`

Some records are never made on the admin's screens: a review is written by a buyer after an order, and a service may
refuse a new role. Such a resource says so:

```ts
// src/resources/<name>/index.ts
export const creates = false;
```

No screen then offers to make one, whatever the caller holds: the list has no "New …" (nor in its empty state), a
row's menu has no Duplicate and a tree row no "Add child", the search palette offers no quick create, and the create
screen's address is not found. Its records are read, changed and deleted as before. An `editor` screen's `create`
is not offered either.

## Records kept from deletion: `deletes`

Some records are never deleted on the admin's screens: the service refuses the delete, or a delete would undo more
than the record (a role taken off every user who holds it). Such a resource says so:

```ts
// src/resources/<name>/index.ts
export const deletes = false;
```

No screen then offers to delete one, whatever the caller holds: a row has no Delete (in its menu or as an icon), the
record page and the side panel have none, a selection offers no bulk delete, and the trash offers no delete for good.
Its records are read, created and changed as before.

## Records kept as written: `edits`

Some records are never changed on the admin's screens, though they may be removed: a buyer's cart, a log entry.
Such a resource says so:

```ts
// src/resources/<name>/index.ts
export const edits = false;
```

No screen then offers to change one, whatever the caller holds: a row has no Edit (in its menu or as an icon), the
record page and the side panel edit no field in place and give no per-field reason, no list cell opens an editor
(a yes/no switch included), a selection offers no bulk edit, and a list whose form opens in a dialog (`formIn`)
opens the record from a row instead. Deleting, bulk deleting, the trash, restoring and deleting for good stay, each
still gated by `deletes` and the caller's permissions; `creates` is separate. Unlike `writes: "readonly"`, which
turns off every generic write, delete included, this takes away the change only.

## Put in order by dragging: `reorder`

A resource whose records keep a place of their own (a menu's entries, a store's banners, the categories under a
category) names the number field that holds it:

```ts
// src/resources/<name>/index.ts
export const reorder = { field: "position" };
// A service whose update is a PUT, or wants the whole record back:
export const reorder = {
  field: "position",
  method: "put",
  body: (row, position) => ({ name: row.name, position }),
};
```

- The list opens in that order (unless `defaultSort` names another) and its sort control calls it "Set order".
- The list's header offers **Reorder**. It replaces the list with the records in their places, each row with a
  44px grip: a mouse drags it, a finger presses and holds it, the keyboard moves it (Tab to the grip, Space, the
  arrows, Space; Escape cancels), and every move is announced (`SortableGrid`). A hierarchy (`tree`) is ordered
  one level at a time: a row's count opens what hangs under it, the path above leads back.
- A drop shows at once and writes only the records whose number changed, one write each (`PATCH` of the field by
  default). A drop that changes nothing writes nothing. The records' own numbers are reused when no two share one,
  so a move rewrites only the rows between where it was and where it went; numbers that repeat (all 0) are
  replaced by 0, 1, 2… on the first move.
- A refused write puts the order back on screen and writes back the ones that had landed, and a toast says so. A
  saved order offers Undo in its toast.
- The field is never typed in: it stays out of the generic forms and out of the list cells, and reads (locked) on
  the record.
- Pure helpers in `src/crud/reorder.ts` (`planReorder`, `slotsOf`, `byPlace`); the mode is `src/crud/ReorderView.tsx`.

## One slice of an entity: `where`

Two screens sometimes share one entity: one list shows one kind of record and another screen handles the rest
(store promotions in one list, flash sales on a page of their own). `where` names the conditions every read of
the list carries, in the tab grammar (`{ field, op, value }`, `docs/search.md` §1):

```ts
// src/resources/promotion/index.ts
export const where = [{ field: "type", op: "eq", value: "voucher,free_shipping,gift" }];
```

The rows, every tab count and the status counts are read within it. It goes last among the list's filters, so
nothing set on screen widens it, and it is never shown as a chip or cleared (`scopeFilters` and `readFilters` in
`src/crud/listTabs.ts`). The one way past it is a tab marked `outsideWhere`, which reads with its own conditions
in place of the slice ([list-tabs-filters](list-tabs-filters.md) §2).

## Facts read from elsewhere: `enrich`

A record that only points at what names it (a pre-order round that holds a product id) cannot be titled from its
own fields. `enrich` reads what is missing for a page of rows at once and answers by row id; each row is merged
with its facts before its title, subtitle, picture and cells are worked out:

```ts
export const enrich = async (rows) => ({
  [rows[0].id]: { subject_name: "Drill", subject_image: "/p.png" },
});
export const identity = { title: (row) => row.subject_name, image: (row) => row.subject_image };
```

It is read once per page and cached; the record's own page and the side panel read it for their one record
(`useLiveList`, `useLiveRecord` in `src/data/live.ts`). A failed read leaves the rows as they came.

## An empty list: `emptyHint`

A list with nothing in it, and nothing narrowing it, says "No … yet.", then `emptyHint` in one quiet line (a
message key or plain text), then the create button. On a phone the empty state is a block as wide as the phone,
never a row of a table wider than it.

## Moves on the selection: `bulkActions`, `bulk`

A list row has a tick box only when the selection bar has something to do with it: the generic **Edit** and
**Delete** where the service can batch them (the generated service port exists and the resource takes generic
writes, for a caller who may write or delete), **Restore** and **Delete forever** in the trash, or a move of the
resource's own. A read-only list, and a verbs-only one with no bulk move, draws no selection column. **Delete is
drawn only where the service can batch-delete**, as Edit is.

A resource adds its own moves in two ways:

```ts
// src/resources/<name>/index.ts
export const bulkActions = [
  {
    id: "take-off-sale",
    label: "Take off sale",
    from: ["on_sale"], // rows in other states are skipped, and counted ("2 skipped")
    when: (row) => !row.locked, // and a rule, per row
    confirm: (rows) => `${rows.length} products stop selling.`,
    reason: "optional",
    reasons: ["Out of season", "Sold out"], // ready-made reasons, chips over the reason box
    fields: [{ key: "until", label: "Until", kind: "date" }],
    // a `select` whose choices the service decides is read when the dialog opens:
    // { key: "slot", label: "Pickup slot", kind: "select", loadOptions: async () => [{ value, label }] }
    defaults: (rows) => ({}), // the form's opening values
    hint: (values, rows) => undefined, // a calm line worked out from what is typed
    check: (values, rows) => undefined, // blocks the run while it answers
    // a component under the fields that reads something of its own while the form is filled (it may use hooks,
    // and gets { values, rows }): advice only, it never blocks the run
    // aside: ({ values, rows }) => <p>…</p>,
    // One call per selected row, in turn (a refusal of one row is kept, the rest carry on)…
    each: { path: (row) => `api/v1/products/${row.id}/take-off-sale`, body: (row, input) => ({}) },
    // …or one call for the whole selection (the default body is { ids, ...fields, reason }):
    // batch: { path: "api/v1/products/take-off-sale", method: "POST", body: (rows, input) => ({}) },
    // …or any function, per row: run: async (row, input) => {}, with input = { reason, values } off the dialog
    // …or one thing done in the browser for the whole selection (print their labels, open one document of them all):
    // all: async (rows, input) => {}, which stands or falls as one, like batch; when its one call answers row by
    // row, resolve with { failed: [{ id, said }] } and those rows are listed with their reasons and not counted done
    touches: ["stock-level"], // other resources whose lists it changes
    done: (outcome) => `${outcome.done} taken off sale.`, // outcome: { done, skipped, failed: [{ id, said }] }
  },
] as const;
```

An entry of `actions` joins the bar with `bulk: true` (it needs a `verb` or a `run`): the same verb, run once for
every selected row it applies to (`from` and `when`), with its own `confirm`, `reason` and `fields`. A move that
needs a different call for many rows is a `bulkActions` entry. The bar shows the first two moves as buttons (a
`danger` one after the plain ones) and the rest behind "More actions". The dialog says how many of the selected rows
the move reaches, asks like a record's own action dialog, runs the rows with their progress, and says the outcome in
place: the counts, and the service's own words for each row it refused. A selection that crossed pages is kept, so a
move reaches rows selected on an earlier page too. Pure helpers in `src/crud/bulkActions.ts`; the run is
`useBulkRun` (`src/crud/useBulkRun.ts`) and the dialog `BulkActionDialog`.

A hand-written list that is no resource (a screen over its own endpoints) runs its moves through the same dialog and
run: `BulkActionDialog` and `useBulkRun` take a `BulkScope` (`name`, `label`, and optionally `idField` and `lifecycle`)
rather than a whole descriptor, and a move that makes one call for all the rows (`all`) hands back the rows the service
refused, each with its words. The lists a run makes stale are the ones whose query key starts with the scope's `name`.

### Tone follows the move's role

A move's dialog (a record's, and the bulk one) asks in the tone of its `role`, so a routine step does not read as a
warning:

| `role`               | Mark beside the title      | The "What this does" box | Cancel button      | Confirm button |
| -------------------- | -------------------------- | ------------------------ | ------------------ | -------------- |
| `forward`, `neutral` | a calm arrow, neutral grey | a calm neutral box       | "Cancel" / "Batal" | the usual one  |
| `danger`             | a warning triangle, red    | red                      | "Keep it as it is" | red            |

The words are the move's own `confirm`; the box only changes colour with the role. Outcomes keep their own tones
(green for done, red for refused).

## What a record's action dialog can ask (`RecordAction`)

Beyond `confirm`, `reason`, `fields`, `schema` and `facts`:

| Field                     | What it does                                                                                                                                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fields(row)`             | The form read off the record, for one that depends on it (a quantity per line of an order, choices worded with its amounts). Record dialog only: such an action is not offered from the selection bar.                              |
| `fields[].kind: "choice"` | A few fixed choices drawn as cards to pick, each with an optional `description` under its label ("Refund Rp 40.000 to the buyer"). `select` stays a dropdown.                                                                       |
| `fields[].defaultValue`   | The value a field opens with; what a person types replaces it.                                                                                                                                                                      |
| `defaults(row)`           | Opening values read off the record, by field key (win over `defaultValue`).                                                                                                                                                         |
| `hint(values, row)`       | A calm line under the fields, worked out from what has been typed ("Stock becomes 12"); never blocks the run.                                                                                                                       |
| `reasons`                 | Ready-made reasons (message keys or text) as chips over the reason box of an action that takes a `reason`.                                                                                                                          |
| `confirmPhrase`           | Words read off the record (its name) that the person types before a move that cannot be undone; the run waits until they match, ignoring case and outer spaces. Never sent. Record dialog only: not offered from the selection bar. |
| `check(values, row)`      | What is still wrong with the values; it now also receives the record. A `check` that throws says nothing.                                                                                                                           |
| `permission`              | What the caller must hold to make the move; without it the move is not shown anywhere (record, list row, bar). None named: open.                                                                                                    |
| `inMenu: true`            | Also offered from a list row's ⋮ menu (after View and Edit), through the same dialog. On a phone: the same menu. On the record page it sits behind a ⋯ button, not as a button of its own.                                          |
| `bulk: true`              | Also offered from the selection bar, once per selected row it applies to (above).                                                                                                                                                   |

## A list without search: `search: false`

A resource whose service has no search (it would ignore `?search=` or refuse it) says so:

```ts
// src/resources/<name>/index.ts
export const search = false;
```

Its list draws no search box and answers no "/" key; the rest of the toolbar (tabs, filters, sort, the ⋮ menu) is
unchanged, and the list never sends a `search` parameter. The palette (`setSearchedResources`) skips the resource
when it looks into records, and the record page's neighbours list has no search field. Absent, or an array of
field names as before: searchable. A reference picker in a form still sends its typed word: say the service has
no search by leaving the resource out of the references that need one.

## Hiding the History tab: `history`

`export const history = false` takes the History tab off the record page, its section from the context pane and
stops reading the record's trail (a log line, a join row). Absent: shown.

## Columns that are empty: `keepEmpty`

A list column whose value is empty (nothing, or a dash) on every row of the page in hand is left out, so a table
(and a phone row) shows values and not a column of dashes. The column picker lists it, unticked, with a note; a
column a person ticked there stays, as does one they turned on after hiding it. The record's name, its status and
the utility columns are never left out. Name the columns that stay anyway, where the emptiness is the point or a
person fills the cell in from the list:

```ts
export const keepEmpty = ["tracking_number"];
```

## Rows under a row: `nested`

A product's variants under the product: `nested` names a row's children (`of`), how one is keyed, titled and
tagged, and the columns they share with the row. The first `shown` (default 2) are drawn under the row, the rest
behind "Show N more", a button (Enter or Space) that says whether it is open (`aria-expanded`). Children are never
selectable, so selection, the selection bar and the row menu only ever reach the rows, and every child cell sits in
the row's own column, so the columns stay aligned. On a phone they are listed inside the row's card.

```ts
export const nested = {
  // `include` asks for the children with the rows; leave it out when `enrich` already reads them for the page.
  of: (row) => row.variants,
  noun: { one: "variant", many: "variants" },
  key: (v) => String(v.id),
  title: (v) => v.name,
  sub: (v) => (v.sku ? `SKU ${v.sku}` : undefined),
  // Words in a quiet pill, or a node of your own (a badge in its own colour).
  tag: (v) => (v.is_primary ? <Badge color="red" size="xs">Main</Badge> : undefined),
  columns: [
    // A column of the children's own (`nested:stock`): the row shows `parent(children)`.
    { id: "stock", header: "Stock", numeric: true, child: (v) => v.stock, parent: (all) => total(all) },
    // Or in a column the row already has (`column`): the row keeps its own cell, sorting and editing there.
    { id: "price", column: "price", header: "Price", child: (v) => money(v.price), edit: priceEdit },
    // `child` also gets the row, for a cell that depends on it (a switch its state locks).
    { id: "status", column: "status", header: "Active", child: (v, row) => <VariantSwitch v={v} row={row} /> },
  ],
};
```

A child's value edits in its cell when its column has `edit` ([cell editors](cell-editors.md#6-a-childs-value-nested-rows)).

### A nested row's status

A nested row (`nested`) draws its state pill only when it differs from its parent's, so active variants under an
active product do not repeat "Active" on every line. `nested.showSameStatus: true` keeps it. A nested column placed
in the status column (`column: "status"`) draws the child's cell there instead.

## A status cell of the resource's own, and marks under the name

The list's status column draws the state's pill. A resource that formats its status with a function
(`formats: { status: (value, row) => <MySwitch row={row} /> }`) draws that cell itself: a switch that saves when
flipped, with whatever else the write must carry. A format token (`"badge"`) leaves the pill.

`identity.marks(row)` draws small marks under a row's name on the list (badges in the resource's own colours, from
facts its `enrich` read for the page); null for none. Only the list's name cell draws them.

## Related shapes

```ts
interface IncludeConfig {
  name: string;
  fk: string;
  resource: string;
  label: string;
}
interface ColumnOverride<T> {
  field: string;
  header?: string;
  cell?: (row: T) => ReactNode;
  hidden?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  defaultHidden?: boolean;
}
interface FieldOverride {
  field: string;
  label?: string;
  hidden?: boolean;
  input?: ComponentType<CrudFieldInputProps>;
  options?: { value: string; label: string }[];
  relation?: { resource: string; labelField: string };
}
interface DetailTab<T> {
  label: string;
  resource?: string;
  foreignKey?: string; // related list
  component?: ComponentType<{ item: T }>; // or custom
}
// list-cell formatting (a string token resolved by formatTokens, or a function)
type CellFormat<T> = string | ((value: unknown, row: T) => ReactNode);
// one form section; FieldGroupItem is a bare name or { name, input?: token, dependsOn? }
interface FieldGroup {
  title: string;
  description?: string;
  fields: FieldGroupItem[];
}
```

> **Auto** fields come straight from the generated schema. **Config** fields are the five Tier-1
> knobs in `src/resources/<name>/index.ts` (`listSchema` → `listFields`, `editSchema` →
> `editableFields`, `includes`, `formats`, `fieldGroups` → `groups`). **Override** fields are wired
> via the overrides map in [custom-screens](../guides/custom-screens.md). The engine honors all of them.
