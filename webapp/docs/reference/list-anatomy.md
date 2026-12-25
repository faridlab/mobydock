# List anatomy

How a list row is drawn and how a list fits the room it has: the record's picture in its name cell, the line
under the name, which columns give way when the list is narrow, the "+n columns" hint, two-line headers, and
the flat phone row. Each piece is an optional export of the resource's config folder
(`src/resources/<name>/index.ts`); a resource that exports none gets a working default.

## 1. Where things are

| Path                                  | What                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `src/crud/columnFit.ts`               | `fitColumns`, `defaultColumnPriority`, `estimateColumnWidth`, `priorityOf`: pure                             |
| `src/crud/identity.ts`                | `identityFields` (what the title and subtitle read), `pictureOf` (a row's picture)                           |
| `src/components/RecordPicture.tsx`    | The photo tile, the "no photo" tile, the avatar and the hover preview                                        |
| `src/components/DataTable.tsx`        | `fit`, `shownColumns`, `onFitHiddenChange`, `onShowColumns`; the phone rows; the footer and the loading rows |
| `src/components/theme/tokens.css`     | `.bb-th-label` (two-line headers), `.bb-cols-hint`, `.bb-phone-*` (phone rows)                               |
| `src/crud/pages/ResourceListPage.tsx` | Gives each column its priority and width, and wires the hint to the column picker                            |
| `src/lib/format.ts`                   | `formatMoneyRange`: a range of amounts written short for a list cell                                         |

## 2. The record's picture (`identity.image`, `identity.avatar`)

```ts
// src/resources/product/index.ts
export const identity = {
  title: (row) => row.name,
  subtitle: (row) => [row.sku, row.category_name].filter(Boolean).join(" · "),
  image: (row) => row.images?.[0]?.thumb ?? null, // a URL, or null for "no photo"
  status: "status",
};

// a banner: a wide tile
export const identity = { image: (row) => row.image_url ?? null, imageShape: "wide" };

// a person: a round avatar with their initials, or their photo over them
export const identity = { avatar: true };
export const identity = { avatar: (row) => row.photo_url ?? null };
```

- **The tile** is 40 by 40 (a `wide` one 80 by 45), radius 8, with a hairline drawn over the photo, cropped to
  fill (`object-fit: cover`). It sits inside the name cell, before the title and the subtitle.
- **No photo.** `null` (or a photo that fails to load) draws a grey tile with a photo mark, labelled "No photo" /
  "Tidak ada foto". A resource that names no `image` and no `avatar` draws no tile at all.
- **The avatar** is round, neutral grey, with the initials of the title's words (letters only: "Budi · 4/5"
  reads "B").
- **Loading.** The image is lazy and decoded off the main thread, with its width and height set, so nothing
  moves as it arrives.
- **The preview.** After the pointer rests on a photo for about half a second, it shows at 240px wide. Only on a
  screen with a fine pointer (`(hover: hover) and (pointer: fine)`): a touch screen has no hover, so a tap opens
  the record as it always did.
- **Elsewhere.** The same picture opens the record panel (48px), fills the record page's tile (52px) and leads
  each record found in the search palette (28px).

## 2a. A word beside the name (`identity.tag`)

```ts
export const identity = {
  title: (row) => row.name,
  tag: (row) => (row.is_default ? "Default" : undefined),
};
```

The one record that stands out among its kind gets a short word in a quiet grey pill after its name, in the
list's name cell (and so on the phone row). The field it reads is not repeated as a column, as for the title and
the subtitle. Use it instead of a yes/no column that is "yes" on one row only.

## 2b. A row's next move (`role`, `inList`)

A list row offers its next move in a column of its own: the first **forward** move (`role: "forward"`) that can
run in the row's state. A neutral move is offered only when the resource says `inList: true`, and a danger move
(`role: "danger"`: Suspend, Cancel) never is, so a rare or harmful move is not presented as the next thing to do.
`inList: false` keeps a forward move off the list too ("Make default", which would fill a column of every row).
A resource with no move on the list gets no such column; the record still offers every move.

The button is an outline pill by default. A resource sets `nextMove: "lead"` to fill it (the near-black pill, the
same one the record's lead move uses), so a list where one step follows another (an order's accept, pack, hand
over) shows what to do next at a glance; a product sets it for every list with `setListLook({ nextMove: "lead" })`,
and a resource's own `nextMove` wins over it either way. The button is the same compact pill (30px high) at every
width: on a phone it already sits on its own line under the row's values, so it does not take width from the name,
and the row grows by nothing. Only its look changes: it starts the same move as the outline button, behind the same permission check and
confirm.

## 3. The line under the name, said once

The subtitle stays on one line, cut with an ellipsis, with the whole of it on hover. Its width never counts
toward the name column's, so a long code cannot push the other columns off.

When the resource writes no subtitle, the line is the code, number or slug the row carries. A value that is only
an id (a uuid, or its first segment) is never that line: write `identity.subtitle` for what a reader wants there,
for example `` `${row.items.length} items · created ${formatDate(row.created_at)}` ``. The function sees the row as
enriched (`enrich`), so facts read from elsewhere are available.

A field the title or the subtitle already says is not shown again as a column. The engine finds those fields
by calling the two functions once on an empty record and noting what they read; a relation they read
(`row.customer?.name`) takes its key's column (`customer_id`) with it. A field read only behind a condition the
empty record never meets is missed, so name the fields outright where it matters:

```ts
export const identity = {
  title: (row) => row.product_name ?? row.sku ?? `${row.available} available`,
  fields: ["product_name", "sku"], // `available` stays a column
};
```

## 3a. Empty columns, and the selection column

A column that is empty on every row of the page is left out (`keepEmpty` names the exceptions; the column picker
offers the rest) — see [resource-descriptor](resource-descriptor.md#columns-that-are-empty-keepempty). The tick box
column exists only when the selection bar has something to do with a selection (generic edit or delete the service
can batch, trash restore, or `bulkActions`) — see [resource-descriptor](resource-descriptor.md#moves-on-the-selection-bulkactions-bulk).
A nested row says its state only when it is not its parent's. A resource can word its create button
(`createLabel`) and put its own moves in the row's ⋮ menu (`RecordAction.inMenu`). A list opened on a filter from
another screen (`?where=`) names a reference by its record ("Variant: Blue / M"), read through the target's own
resource, and a choice by the resource's word for it; any other condition keeps its field, operator and value.

## 4. Columns give way to the room (`columnPriority`)

```ts
export const columnPriority = {
  "nested:price": 1, // a nested column, by `nested:<id>` (or its bare id)
  "nested:stock": 1,
  status: 1,
  sold_30d: 2,
};
```

The table measures its own container, not the window, so a list beside an open record panel fits as well as
one on a full screen. While the columns need more room than it has, it hides the one that matters least, and
among equals the one furthest right, until the rest fit:

- **1** stays longest, **3** goes first. Absent for a column, the priority is read off its kind: the status and
  money 1; a reference, a number, a choice, a flag or a short text 2; a date, a long text or a raw key 3.
- **Never hidden:** the record's name, the tick box, the pinned next move (`__next`) and row menu
  (`__actions`). So a hidden column never slides under a pinned one.
- **The widths** are estimates from the column's kind and header (never under 96px; a header gets two lines).
  The table then measures itself: when it is still wider than its room, one more column goes. The name column
  takes the room the others leave.
- **"+n columns" / "+n kolom".** While columns are hidden for room, a small pill in the name column's header
  says how many, and opens the column picker. The picker shows them unticked, with a line saying why. Ticking
  one brings it back for good, keeping what is on screen too; the table may then scroll sideways.

A table outside the list screen opts in with `<DataTable fit />` and gives its columns `meta.priority`,
`meta.minWidth` and `meta.keep`; a column with no priority is never hidden.

## 5. Headers

A header reads on two lines at most and is cut after that, with the whole header on hover. A column is never
narrower than 96px. The column's menu (sort, filter, hide) floats over the end of its header under the
pointer, so it does not take a share of a narrow column. The header's rule and the row dividers run to the
card's right edge, under the pinned columns too.

## 6. Phone rows

Under 640px of the list's own width (a phone, or a list squeezed beside the record panel), each record is a flat
row with a hairline under it, never a bordered card inside the card:

```
[tile] Title, on two lines at most                           [⋮]
       The line under the name
       Rp 74.000 · Stok 100                             (Aktif)
       [Next move] [Ubah]
         ↳ Child row · Rp 70.000 · Stok 40              (Aktif)
```

- The meta line carries the two visible columns that matter most (by priority, then by order), leaving out an
  empty one. A money column reads alone ("Rp 74.000"); any other carries its header ("Stok 100"). A column marks
  itself with `meta.bare`; on the list screen a money field (a `currency` format, a money-named number, or a
  money-named field the resource formats) and a nested column with `money: true` do.
- A resource keeps a value on every phone row beside those two with `columns: [{ field, phone: true }]`
  (`meta.phone`), for a value a person needs at a glance that its priority would leave off (a product's stock and
  showcases beside its two prices). It stays even when its text reads empty, since its cell may draw a value worked
  out from the row. An override with no `cell` on a computed column (a `formats` key that names no field) tunes that
  column rather than replacing it.
- A column a person ticks in the column picker is readable on the row: when the two values above do not hold it, it
  is written under them as "Name: value", one to a line (`phoneAsked`). A column that starts hidden (`updated_at`,
  `columns[].defaultHidden`) never takes one of the two places (`phoneAside`), so a row nobody changed stays as it is.
  A record with nothing in that column has no line for it.
- What a person chooses in the picker is kept in this browser, per account and list (`crud/columnChoice.ts`), and
  comes back with the list. The row height is kept with them. "Reset" in the picker returns to what the list starts
  with. The columns that hold the row's buttons are not offered, and cannot be hidden.
- The status pill sits at the right of the meta line; the row menu is a 40px target at the top right and holds
  every row action, whatever `ListLook.rowActions` draws on a wide row (`icons` puts edit and delete as icons
  there, which on a phone squeezed the name to a few characters); the next move, when the row has one, is under the
  meta line.
- A row's children (a product's variants) are listed under it, indented, each with the same two values and its
  status, and the "Show N more" line.
- A wrapped meta line never starts with a stray dot.
- The row's controls stay in reach: a column whose `meta.control` is set is drawn on a line of its own under the
  meta line, live and with its header, on every row, however many values the row has and whether or not it holds a
  value; it is never counted among the two values. A yes/no field switched in its list cell is a control by
  itself; a resource marks a cell it draws itself (its own switch, a link to another record) with
  `columns: [{ field, control: true }]`. The controls are hidden while rows are being selected.
- Nothing else edits inside a phone row. A yes/no switch flips in place, as on a wide row; a row with any other
  editable field, or a child with an editable value, carries an "Ubah" button that opens the edit sheet
  (`DataTable` `rowEdit`, `CellEditSheet`; [cell-editors §5](cell-editors.md#5-on-a-phone)). It sits under the
  values, beside the next move (on the status's line when the row shows no values and has no next move), so the
  name keeps the head's width, and the row's menu then leaves out its own Edit: a card offers one way to edit
  (`PhoneRowEdits`, `src/components/datatable/celledit/surface.ts`).

- A table that is a record's own tab (`ServerTable`: a ledger, a history, what hangs off a record) draws every
  column on its cards, not the best two: `phoneValues` is `"all"` there, a number returns to the list's rule, and
  `meta.role` ("title", "status") and `meta.priority` order the card as they do on the list screen. A value wider
  than the card wraps inside it instead of being clipped: a value wraps at its words (a cell may draw a bare text
  node, so the rule sits on the value, not on an element inside it) and a word is broken only when it alone is wider
  than the card (an email address).
- A `ServerTable` slides sideways when its columns need more room than its card has, unless it is given `fit`: then
  the columns that matter least (`meta.priority`, 3 first) are left out until the rest fit, the header says how many
  ("+2 columns"), and pressing it shows them all.
- A card with more values than the default two (`phoneValues` of `"all"`, or `meta.phone` values) has no room
  beside them for the status pill, which would squeeze them to a few characters a line. The pill takes a line of
  its own under the name (`data-phone-status-row`); a card with two values or fewer keeps it at the right of the
  meta line.

### Selecting rows on a phone

A phone row has no tick column. Where the list has something to do with a selection (the same rule as the desktop
tick boxes: a bulk move, or the generic edit or delete the service can batch; in the trash, restore and delete for
ever), selection mode is reached two ways:

- **Long press** a row: about half a second with a finger or pen held still (`LONG_PRESS_MS`, `useLongPress` in
  `src/components/datatable/longPress.ts`), with a light haptic tick where `navigator.vibrate` exists. Drifting more
  than 10px (a scroll), lifting early or pressing on a control inside the row (its menu, its next move) starts
  nothing; a mouse never long-presses. The release is not also a tap.
- **"Select"** / **"Pilih"** in the list's ⋮ menu, for anyone who cannot press and hold. It is offered only on the
  phone shape.

In the mode every row shows a tick (a labelled checkbox) and is lit while ticked, a tap ticks or unticks it instead
of opening it, the row's own menu and next move are put away so a tap cannot run one by mistake, and the selection bar
stays pinned at the bottom (above the phone's tab bar when it shows). Before anything is ticked the bar says "Tap rows
to select" with a Cancel; after, it shows the count and the moves, and its cross ("Clear selection") leaves the mode.
A bulk move that ran, a delete, a bulk edit and the trash switch also leave it. Rows ticked on a wide window keep their
ticks showing when it narrows. `DataTable` takes `selectMode` and `onSelectModeChange` for this; without
`onSelectModeChange` a phone row never selects.

## 6a. The footer, and a list that is loading

**The footer** (rows per page, the total, the page buttons) is drawn only when there is a page before or after the
one in hand. An empty list, or one that all fits on its first page, has no footer at all: nothing to page through is
not a row of disabled buttons. A screen that passes its own `pager` says its pages with `pageInfo={{ hasPrev,
hasNext }}` (the list screen reads them from its pager); a custom `pager` with no `pageInfo` is always drawn, as it
was.

Under 640px of the list's own width (the same rule as the phone rows) the footer is one row that never wraps,
"Previous · 1–25 of 80 · Next" (`CompactPager`, `src/components/datatable/CompactPager.tsx`), with two 40px buttons
and the range between them. There is no rows-per-page choice in it: on the list screen that choice lives in the
display settings. A `pager` given as a function, `({ compact }) => node`, is told which form to draw
(`<RecordPager compact />`). Wide lists keep the footer, and cursor and page walking, as they were. The phone does not
append pages ("Load more"): the list holds one page at a time under both forms, so selection, the open record and the
row edits all refer to the rows on screen.

**Loading.** While rows load, the table draws six placeholder rows shaped like real ones: a cell for each visible
column (a small square for the tick box, a dot for the row menu, a pill for the next move and the status), the name
cell with the picture's tile when the list has pictures (`meta.picture` on the title column: `square`, `wide` or
`round`) and two lines of text, and bars of varying width in the rest. A phone draws six flat-row placeholders of the
same shape with no table header above them. The placeholders fade in a loop (Mantine's `Skeleton`), and stand still
for a person who prefers reduced motion (`.bb-skel` in `tokens.css`).

## 7. Money ranges

A cell that sums up several amounts (a product's price over its variants) writes the range short, so the money
column keeps its width and the status beside it still fits:

```ts
import { formatMoneyRange } from "@/lib/format";

parent: (variants) => formatMoneyRange(lowest, highest),
// 43000 to 80000: "Rp 43rb – 80rb" in Indonesian, "Rp 43K – 80K" in English
// 62000 to 62000: "Rp 62.000", a single price stays whole
```

- The currency mark is written once, where `LOCALE` puts it; the short units ("rb", "jt" / "K", "M") follow
  the interface's language (`setLocale`), through `Intl` compact notation with no space before the unit.
  The shape around the two ends is the `table.money.range` message.
- One amount, or a low and a high that are the same, is written in full. So is a range whose two ends would
  read alike when short (43.000 and 43.040), which would otherwise look like one price.
- A single amount in a cell (a variant's own price) stays `formatCurrency`.

## 8. Words

`list.picture.none`, `table.columns.more`, `table.columns.moreLabel`, `table.columns.fitNote` and
`table.money.range`, `list.range.span`, `list.range.spanOf` and `list.range.spanOfAbout` (the compact footer's range), in `en` and `id`.
