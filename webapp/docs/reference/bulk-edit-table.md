# Bulk-edit table and quick fill

A table of rows whose cells are typed in place, saved by the page's one save bar, with a "quick fill" row above it
that puts one value into many rows at once. Use it where a person edits a few columns of many rows in a sitting (a
price list, a stock take, a schedule of fees) and a list cell that saves one value at a time would be the wrong
tool. It holds no rules about the content: the screen names the columns, validates, and decides what a percent
means.

```ts
import {
  BulkEditTable,
  QuickFill,
  applyChanges,
  bulkCellKey,
  useBulkEditSection,
} from "@/components/shared";
```

The code is `src/components/bulk/`: the pure rules in `bulkEdit.ts`, the table in `BulkEditTable.tsx`, the strip in
`QuickFill.tsx`, the typed field both use in `BulkField.tsx`, and the keyboard moves in `bulkNav.ts`.

## 1. How it differs from the list's cell editors

The list's cells ([cell-editors](cell-editors.md)) save one value at a time to the resource and show it at once.
This table saves nothing by itself: every typed value is called back at once to the screen, which holds the rows;
the page's `SaveBar` saves them all together. It reuses what is shared with the list: the cell-input token (a soft
well, 10px radius, a 2px indigo ring on focus, red on a refusal, 32px tall), `MoneyInput` and the percent scale,
`RemoveButton`, `BottomSheet`, `useSaveSection`, the leave guard, and the store's i18n.

## 2. The data

| Type            | What it is                                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BulkRow<T>`    | `id`, `values` (by column key), `saved` (the values last saved: a cell that differs is a change), `data` (yours, for the lead cells), `label` (for screen readers), `readOnly` (`true`, or the column keys it locks)         |
| `BulkGroup<T>`  | `id`, `rows`, and an optional `header` node: a group with a header is a header row and its children; without one it is just its rows                                                                                         |
| `BulkColumn<T>` | `key`, `label`, `kind` (`number`, `money`, `percent`, `text`; none means read-only, drawn by `render(row)`), `width` (a CSS length), `align`, `currency`, `decimals`, `placeholder`, `readOnly(row)`, `stacked`, `quickFill` |
| `BulkChange`    | `{ rowId, column, value }`: one cell changed. The table, the quick fill and your code all speak it                                                                                                                           |

`applyChanges(groups, changes)` lays changes into the groups and leaves every row nothing touched as the same
object. Errors and warnings are objects keyed `"<row id>.<column key>"` (`bulkCellKey(rowId, column)`), the way
`RowsEditor` keys its own.

## 3. The table

```tsx
<BulkEditTable
  columns={columns}
  groups={groups}
  onChange={(changes) => setGroups((now) => applyChanges(now, changes))}
  errors={errors}
  warnings={warnings}
  selected={selected}
  onSelectedChange={setSelected}
  selectionActions={<Button onClick={dropChecked}>Remove checked</Button>}
  onRemoveRow={(rowId, groupId) => …}
  onRemoveGroup={(groupId) => …}
/>
```

- **Group rows.** A group with a `header` draws it on a row of its own, with a checkbox that checks all the
  children (half-checked while some are) and a cross that calls `onRemoveGroup`. Children sit a little inward.
- **Typed cells.** `number` (whole by default, `decimals` for more), `money` (the currency's own sign, separators
  and scale, through `MoneyInput`), `percent` (a `%` field) and `text`. A cell the row cannot edit
  (`row.readOnly`, `column.readOnly(row)`, or the whole `disabled` table) draws the column's `render(row)`, or a
  plain dash. Use `render` to say why ("Not in the sale") or to put a button there.
- **Errors and warnings** stand under their cell, tied to the field (`aria-describedby`); an error turns the field's
  ring red and marks it invalid, a warning is amber text and saves anyway. An error takes a warning's place.
- **Selection.** Give `selected` and `onSelectedChange` to get the checkboxes, a "select all" in the header, and a
  strip with the count, "Clear selection" and your `selectionActions` while any row is checked. Leave them out for
  no checkboxes, or pass `showSelection={false}` to hide them for now (a phone that checks only when asked).
- **Removing.** `onRemoveRow(rowId, groupId)` puts a cross at the end of each row; a row with no group header and no
  `onRemoveRow` removes its group through `onRemoveGroup`.

### The keyboard

| Key                 | Does                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Arrow Up / Down     | the same column, one row up or down (skipping rows with no field there)                                                              |
| Arrow Left / Right  | the previous or next cell, only when the caret is at the edge of what is typed; inside it, moves the caret                           |
| Tab / Shift+Tab     | the next or previous cell in reading order, across rows; from the first or last cell Tab leaves the table as usual                   |
| Enter / Shift+Enter | keeps what was typed and moves down (up); from the last row it leaves the cell                                                       |
| Escape              | puts the cell back to what it held when it was entered; with nothing to put back it is left to the dialog or drawer around the table |
| Shift+Space         | checks or unchecks the row (not in a `text` cell, where it types a space)                                                            |

Each typed value is called back at once, not when the cell is left, so Cmd+S pressed from inside a cell never
misses it. Escape sends the original value back the same way. A cell keeps what is being typed while it has focus,
so a derived cell (section 5) is never re-worked from its partner under the person's hands.

The cross and the checkbox are ordinary buttons and checkboxes: reach them with the mouse or by Tab from outside the
cells. Tab inside the grid moves between cells only.

## 4. The save bar

```tsx
const { changes } = useBulkEditSection({
  id: "items",
  groups,
  columns,
  extra: addedOrRemovedSinceSave, // changes the table cannot see
  save: () => api.saveItems(groups),
  reset: () => setGroups(saved),
});
```

It registers the table as a save section: dirty while any cell differs from its row's `saved` values, with the bar's
count being the changed rows (`count: "cells"` counts cells). A view column (section 5) is never a change of its own.
It needs a `SaveScope` (or `SettingsPage`) around it; the bar, the leave guard and Cmd+S come with that
([save-bar-and-settings](save-bar-and-settings.md)). `countChangedRows` and `countChangedCells` are the same count,
for a screen that wants it elsewhere.

## 5. A percent of a reference

A column can say its number sits "so much off" another number. The table knows nothing about what that means: the
caller passes three functions, including its own rounding.

```ts
const offer: BulkColumn<Item> = {
  key: "offer",
  label: "Offer",
  kind: "money",
  percent: {
    reference: (row) => row.data?.list, // what to measure against; null: none
    fromPercent: (ref, pct) => Math.floor((ref * (100 - pct)) / 100 / 100) * 100, // 20% off, down to a hundred
    toPercent: (ref, value) => Math.round(((ref - value) / ref) * 100), // a whole percent
  },
};
const off: BulkColumn<Item> = { key: "off", label: "Off", kind: "percent", of: "offer" };
```

`off` is a **view** of `offer`: it shows `toPercent` of the row's offer, and typing a percent sets the offer through
`fromPercent`. It is never stored or counted as a change. A row with no reference gets no field in `off` (a dash), and
Escape in `off` puts the offer back. `percentShown`, `changesFor` and `shownValue` (from `@/components/bulk`) are the same rules without a screen.

## 6. QuickFill

```tsx
<QuickFill
  columns={columns}
  rows={flattenRows(groups)}
  selected={selected}
  onApply={(changes) => setGroups((now) => applyChanges(now, changes))}
/>;
```

One strip above the table: a field for each column that can be typed into (`quickFill: false` leaves one out), an
aim ("All (14)" or "Checked (3)", which follows the table's selection) and an Apply button (an outline pill like the other secondary buttons, so a page's Save stays its one filled button).
Apply puts every filled field into every row aimed at, in column order (a later column wins over an earlier one
that writes the same cell), then clears the strip and says what it did ("3 rows filled. 1 row skipped: …"). A cell a row cannot edit is
left alone. Filling the percent column applies the caller's `fromPercent` row by row, so each row's own reference and
rounding are used; a row with no reference is skipped and counted. `planQuickFill` is the same plan without a
screen, for a test or a screen with its own button.

Under 640px it is one button ("Quick fill") that opens the same fields in a `BottomSheet`, with Apply (the same outline pill) in its foot.

## 7. On a phone

Under 640px of its own room, or under what its columns need (their px widths, and 120px for a column without one; `STACK_BELOW`, the table's own width once measured, the window's before that) the table
draws no table: each group is one bordered card.

- The card's first line is the lead: the first read-only column, with the checkbox before it and the cross after it.
  A group with a header puts the header on that line and each child under it, split by a hairline.
- A read-only column is a plain line of detail under the lead (`stacked: "meta"`, the default for a column without a
  `kind`); `stacked: "field"` shows it as a labelled value, `"hidden"` leaves it out.
- Each editable column is a labelled field, two to a row, 44px tall with a numeric keyboard (`data-control-height`
  says 44; the table's is 32). An error or warning stands under its field. The keyboard moves still work.

## 8. A worked example: a price list

```tsx
import { useState } from "react";
import {
  applyChanges,
  type BulkColumn,
  type BulkGroup,
  BulkEditTable,
  bulkCellKey,
  flattenRows,
  QuickFill,
  SaveBar,
  SaveScope,
  useBulkEditSection,
} from "@/components/shared";

interface Line {
  list: number | null;
}

const columns: BulkColumn<Line>[] = [
  { key: "name", label: "Item", render: (row) => row.label, width: "28%" },
  { key: "list", label: "List", render: (row) => money(row.data?.list), align: "end" },
  {
    key: "offer",
    label: "Offer",
    kind: "money",
    percent: {
      reference: (row) => row.data?.list,
      fromPercent: (ref, pct) => Math.floor((ref * (100 - pct)) / 100 / 100) * 100,
      toPercent: (ref, value) => Math.round(((ref - value) / ref) * 100),
    },
  },
  { key: "off", label: "Off", kind: "percent", of: "offer", decimals: 0 },
  { key: "qty", label: "Count", kind: "number" },
];

export function PriceList({ initial }: { initial: BulkGroup<Line>[] }) {
  return (
    <SaveScope>
      <Editor initial={initial} />
      <SaveBar />
    </SaveScope>
  );
}

function Editor({ initial }: { initial: BulkGroup<Line>[] }) {
  const [groups, setGroups] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);

  // Your rules, your words: the table only shows what it is given.
  const errors: Record<string, string> = {};
  for (const row of flattenRows(groups)) {
    const { offer } = row.values;
    if (typeof offer === "number" && row.data?.list && offer >= row.data.list)
      errors[bulkCellKey(row.id, "offer")] = "Must be lower than the list amount.";
  }

  useBulkEditSection({
    id: "lines",
    groups,
    columns,
    save: () => api.savePrices(groups),
    reset: () => setGroups(initial),
  });

  return (
    <>
      <QuickFill
        columns={columns}
        rows={flattenRows(groups)}
        selected={selected}
        onApply={(changes) => setGroups((now) => applyChanges(now, changes))}
      />
      <BulkEditTable
        columns={columns}
        groups={groups}
        errors={errors}
        onChange={(changes) => setGroups((now) => applyChanges(now, changes))}
        selected={selected}
        onSelectedChange={setSelected}
      />
    </>
  );
}
```

A runnable version, on neutral fixtures, is `src/test/bulkFixture.tsx`, used by the tests in `src/components/bulk/`.

## 9. Words

Every word is an i18n key in `en` and `id` under `shared.bulk.*` and `shared.quickFill.*` (Indonesian uses "kamu",
never "Anda"). The column labels, errors, warnings and the empty text come from the screen.
