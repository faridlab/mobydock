# List tabs, filters, sorts and views

How a resource's list finds the records that need work: status tabs with counts, named filters with chips,
a visible sort, and the views it offers. Every piece is an optional export of the resource's config folder
(`src/resources/<name>/index.ts`); a resource that exports none gets a working default derived from its
schema. The same page also keeps raw data (keys, version counters, morph types) off the screen.

## 1. Where things are

| Path                                       | What                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `src/crud/listTabs.ts`                     | `resolveTabs`, `tabStates`, `countPlan`, `countTabs`: tabs and their counts  |
| `src/crud/listFilters.ts`                  | `resolveFilters`, `filterSpecs`, `chipValue`: named filters, pure            |
| `src/crud/defaultSort.ts`                  | `defaultSortFor`, `sortOptions`, `currentSort`: the opening and named orders |
| `src/crud/rawFields.ts`                    | `isRawField`: which fields stay out of sight                                 |
| `src/crud/advancedFilters.ts`              | `setAdvancedFilters`: the opt-in condition builder                           |
| `src/crud/columnFilters.ts`                | `setColumnFilters`, `columnFilterable`, `columnSortable`: header menus       |
| `src/components/datatable/ListTabs.tsx`    | The tab row                                                                  |
| `src/components/datatable/ListFilters.tsx` | Filter controls, "More filters", chips, the sort control, the phone sheet    |
| `src/components/datatable/ListCard.tsx`    | The toolbar, with its laptop and phone shapes (`useCompactList`)             |
| `src/crud/pages/ResourceListPage.tsx`      | Puts them together                                                           |

## 2. Status tabs (`tabs`)

A tab is a named filter. It can join several states, or read another field.

```ts
// src/resources/order/index.ts
export const tabs = {
  items: [
    { id: "all", label: "list.tab.all" },
    {
      id: "unpaid",
      label: "order.tab.unpaid",
      where: [{ field: "status", op: "eq", value: "pending_payment" }],
    },
    {
      id: "to_ship",
      label: "order.tab.toShip",
      where: [{ field: "status", op: "in", value: "paid,processing,ready_to_ship" }],
      attention: true,
    },
    {
      id: "cancelled",
      label: "order.tab.cancelled",
      where: [{ field: "status", op: "in", value: "cancelled,expired" }],
    },
  ],
  // counts: "aggregate" | (ctx) => Promise<Record<id, number>>
};
```

- **Labels** are message keys (`extendMessages`, see [i18n](i18n.md)) or plain text.
- **`where`** is `{ field, op, value }[]` in the wire's own keywords (`eq`, `in`, `ne`, `isnull`, …;
  [search.md](../search.md) §1). `in` takes a comma list. A tab with no `where` narrows nothing; if every
  tab narrows, an "All" tab is put first.
- **Order is fixed.** A tab that holds nothing stays in its place, dimmed, with no number, so tabs never move
  under the reader's finger. An `attention` tab draws its count as a pill. A count past 999 reads in its compact exact form ("5.8k", "5,8rb"; cut, never rounded up). The
  "All" tab shows no count; the footer says how many rows the list holds.
- **`hidden`** (`(ctx: { count }) => boolean`) leaves a tab out of the row while it answers true: a queue that
  only matters when it holds rows, or a rule the store has switched off. It is read on every draw with the tab's
  count (undefined while unknown). The tab the list stands on is always drawn, and a rule that throws keeps its
  tab. A product whose answer is not in the count makes it the count: a `counts` function that answers 0 for a
  tab that does not apply.
- **`outsideWhere`** lets a tab list rows outside the list's own slice (`where`, see
  [resource-descriptor](resource-descriptor.md)): a list of paid orders with an "Unpaid" tab beside them. While
  the tab is chosen, and when it is counted, its own `where` stands in place of the list's; the search and every
  filter set on screen still apply. Such a tab is always counted on its own, since the status aggregate is read
  within the slice.

  ```ts
  export const where = [{ field: "payment", op: "eq", value: "paid" }];
  export const tabs = {
    items: [
      { id: "all", label: "list.tab.all" },
      // …tabs within the paid orders…
      {
        id: "unpaid",
        label: "order.tab.unpaid",
        where: [{ field: "payment", op: "in", value: "pending,expired" }],
        outsideWhere: true,
      },
    ],
  };
  ```
- **The URL.** The chosen tab is `?tab=<id>` (the default tab is left out), so another screen links to it:
  `` `${paths.list(app, "order")}?tab=to_ship` ``.
- **The opening tab (`defaultTab`).** A list whose work waits in one tab opens there when it holds rows:

  ```ts
  export const defaultTab = "requested"; // a tab id
  ```

  When that tab holds nothing, or its count cannot be read, the list opens on its first tab. The choice is
  made once per visit, when the first counts arrive, and never moves under the reader afterwards. A `?tab=`
  in the address always wins, and such a list names every tab it moves to (`?tab=all` included). Absent: the
  first tab.
- **A tab's own order (`sort`).** A tab that is a queue reads oldest first while the rest of the list reads
  newest first: `{ id: "waiting", …, sort: { field: "created_at", dir: "asc" } }`. It holds while the reader has
  chosen no order; once they pick one (the sort control or a column header), theirs holds on every tab. Absent:
  the list's `defaultSort`, else newest first on its own date.
- **No export:** one tab per value of the status field, worded by `valueLabels`, now with counts.
- **One tab** (a list with no status) draws no tab row.

### Counts

| `counts`      | What runs                                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| absent        | One status aggregate (`group_by=<status>`) answers every tab that is a plain `eq`/`in` set of states, summed per tab; each other tab gets its own `count`, all in parallel |
| `"aggregate"` | Only the aggregate; a tab it cannot answer shows no number, and a failed aggregate shows none                                                                              |
| a function    | `(ctx) => Promise<Record<tabId, number>>`, with `ctx = { descriptor, tabs, filters, search }`                                                                              |

A backend with no aggregate or count (the read fails) still gets numbers: each tab is then counted by the total
of its own one-row list page, which reads the same filters and search the list does. Counts are taken within the search and every other filter in force (not the tab's own), and the search
travels as `search=` beside the filters. Their query key starts with the resource name, so any action whose
`touches` names the resource (and every generic write) counts again. A failed count hides the numbers and
keeps the tabs. The "All" tab is never counted.

## 3. Named filters (`filters`)

```ts
export const filters = [
  { field: "courier" }, // enum → tick list
  { field: "placed_at", label: "order.filter.placed" }, // date → presets + range
  { field: "fulfilment_method" },
  { field: "customer_id" }, // a reference → searchable picker of customers
  { field: "is_paid", control: "boolean" }, // yes / no / any
];
```

- **Controls** follow the field kind: `enum` (multi-select tick list), `date` (Today, 7 days, 30 days, this
  month, or a picked range), `reference` (searchable picker over the target resource, by the same
  resolution `includes` uses), `boolean` (Any / Yes / No), `number` (min and max). `control` overrides it.
  A plain text field gets a "contains" box.
- **A related record's column.** A field spelt with a dot names a column of a related record rather than the
  resource's own: `{ field: "showcases.showcase_id", control: "reference", relation: { resource: "showcase",
  labelField: "name" }, single: true }` keeps the products placed in the chosen showcase. `relation` says where its
  choices come from (the resource's own fields find their target by themselves); `single` makes the picker take one
  record, for a backend that matches a related column by equality only (salt sends
  `relationship[showcases][showcase_id]=…`; a flavour that cannot express it refuses the filter rather than drop it).
- **Choices the service keeps.** A field whose values are not a fixed list in the schema but one the service
  keeps (the groups its records fall into, listed by an endpoint of its own) reads them with `choices`, a function
  answering the values, or `{ value, label }` pairs: `{ field: "group", choices: readGroups, single: true }`. It is
  an `enum` filter drawn as a searchable picker, of one value with `single`, else of several; the values are read
  once the filter is drawn and kept for a minute, and its chip says the choices' own words.
- **Placement.** The first 3 sit in the toolbar as buttons; the rest go behind "More filters" / "Filter
  lainnya". The toolbar goes by its own width, not the screen's: a filter that would push the row onto a second
  line (search, sort, reload and ⋮ keep their room) waits behind that button too, so a list beside an open
  record panel or on a small laptop never wraps (`toolbarFilterCount` in `crud/listFilters.ts`; the widths are
  estimates from the button text, a little generous).
- **Chips.** Each filter in force is one chip, "Label: value ×", in the list card's `below` slot, then
  "Clear all" / "Hapus semua" and "n results" / "n hasil". A filter set from a column's header menu is
  chipped too.
- **The filtered-empty state** names the tab, filters and search that emptied the list and keeps its one
  clear action.
- **No export:** every field the backend filters on, from the generated list-filter schema
  (`<entity>ListFilterSchema`), each with the control its kind calls for: a choice, a date or number range,
  yes/no, a related record, or words a value contains. Left out: the record's id, long text, json, an id with no
  related resource, and the status field the tabs already choose. A resource generated without that schema gets
  the enum and date fields of its list (its `listSchema`, else its columns). `filters = []` offers none, for a list
  whose service filters on nothing a reader would pick; naming `filters` replaces the default with your own list.
- **Compose instead of replacing:** `filterExtras` adds filters to the default; they lead in their order, so they
  are the first in the toolbar, and one naming a default field takes its place (a label, a related record or
  choices) rather than repeating it. `filterOmit` leaves default fields out. Both are ignored when `filters` is
  named.

A date filter sends `gte` on the first day and `lte` on the last: the day itself for a date column, the start
and end of the local day in UTC for a timestamp.

### The condition builder

The WHERE/AND builder (field, operator, value) is off by default. A product whose readers build conditions
turns it back on once, at startup:

```ts
import { setAdvancedFilters } from "@/crud/advancedFilters";
setAdvancedFilters(true);
```

### Filters in a column's header menu

Each column's header menu offers a sort, hiding the column and, by default, a filter on that column. A resource
takes a column's filter or sort back out with a `columns` override:

```ts
export const columns = [{ field: "orders_count", filterable: false, sortable: false }];
```

Some services refuse a filter they were not told about (answering 400 `invalid_query`) instead of ignoring
it. A webapp on one of them asks, once at startup, for header filters only where a resource names them; the
named filters in the toolbar keep doing the filtering:

```ts
import { setColumnFilters } from "@/crud/columnFilters";
setColumnFilters("named");
// then, per resource, the columns its service does filter:
export const columns = [{ field: "status", filterable: true }];
```

## 4. Sorts (`defaultSort`, `sorts`)

```ts
export const defaultSort = { field: "placed_at", dir: "desc" };
export const sorts = [
  { id: "newest", label: "list.sorts.newest", field: "placed_at", dir: "desc" },
  { id: "oldest", label: "list.sorts.oldest", field: "placed_at", dir: "asc" },
  { id: "total", label: "order.sort.total", field: "grand_total", dir: "desc" },
];
```

The toolbar shows "Sort: Newest" / "Urutkan: Terbaru". A sort set from a column header reads "Price,
descending". Without `sorts`: newest and oldest on the list's own date (the first of `date`, `placed_at`,
`requested_at`, …, `created_at` the resource has) and the title A–Z and Z–A. Without `defaultSort`: newest
first on that date. `defaultSort = false`: no opening order, so the list reads in the backend's own order (no order is
asked for) until the reader picks one, for a list whose readers know it in that order.

## 5. Views (`views`)

```ts
export const views = ["table", "tree"]; // "table" | "tree" | "board" | "calendar" | "timeline"
```

Absent: the table, plus the tree for a resource whose records hang under one another. Board, calendar and
timeline show only when named (calendar and timeline also need the draft views of the build). A
`defaultView: "Tree"` keeps its tree. Trash is an entry of the ⋮ menu on every list; on the trash screen the
way back stays in the heading.

**A tree row's menu.** Each row of the tree has a ⋮ menu at its end, the table row's own: View, Edit, the
resource's `actions` that ask for `inMenu`, **Add child**, Duplicate and Delete (an item the resource's writes or the
caller's permissions rule out is left out). Add child opens the create screen with the row as the parent:
`/<app>/<resource>/new?parent=<id>`, where the create screen sets the resource's tree field (`treeParentOf`: the
`parent…_id` rule or `tree`) to that id before anything is typed, and sends it with the new record. `paths.createUnder`
builds the address. A resource with `formIn: "dialog"` opens its dialog with the parent set instead; one with an
`editor.create` screen of its own offers no Add child, since that screen cannot be told the parent. `addChildLabel`
words the item in the resource's terms ("Add subcategory"). `?parent=` on a resource with no tree field is ignored,
and combines with `?from=` (a duplicate): the parent given wins over the one the source had. To move a row's
next-move pill into the menu, give the action `inMenu: true` and `inList: false`. The narrow tree beside a record
has no menu.

## 6. Phones

Under 640px of screen, or of the list's own column (a list beside an open record panel), the toolbar takes
its phone shape: the search on its own full-width row, then one row with Sort, Filter and ⋮. Sort and Filter
open bottom sheets with 44px rows. The Sort button reads just "Sort" / "Urutkan"; the order in force is ticked
inside the sheet. A sheet is as tall as its content, at most 85% of the screen (scrolling inside), with a grab
handle and radius 16 on top. The "/" key hint is hidden there and on any touch screen. The tab row
scrolls sideways with snap, fades at the end that has more, and scrolls the chosen tab into view.

## 7. Raw data stays hidden (`rawFields`)

By default the list, the record's details and the panel leave out:

- a key (`*_id`) that cannot be shown as the name of the record it points at. A key that can (an `includes`
  entry, a stated relation target) shows that name; where no name resolves the cell reads "—", never a piece
  of a uuid;
- `version` (and `lock_version`, `row_version`);
- a morph type: `<x>_type` beside an `<x>_id`.

A row with no title field is titled by the resource's noun, never by its id. A resource shows any of these
anyway by naming it: `export const rawFields = ["version"];`.

`humanize` spells acronyms as acronyms (SKU, SNI, MPN, URL, ID, PDF and the rest of `lib/words.ts`) and drops
a money field's trailing "amount": `price_amount` reads "Price". That rule is for field names only; a stored
value (an enum member) keeps it, so `partial_amount` reads "Partial amount" (`valueWords`).

## 8. Words

All engine words are i18n keys (`list.sort.*`, `list.sorts.*`, `list.filters.*`, `list.filter.clearAll`,
`list.tab.all`) in `en` and `id`. A product's own tab and sort labels are its own keys, added with
`extendMessages`.
