# Cell editors

How a value is changed in its list cell: which cells edit, how the keyboard works, how a save behaves, the
editors per kind, the phone's edit sheet, and how to write an editor of your own. The code is
`src/components/datatable/EditableCell.tsx`, `src/components/datatable/celledit/` and
`src/crud/useFieldCommit.ts`; the policy is `src/crud/editability.ts`.

## 1. Which cells edit

| Knob                                                  | Where                                | Effect                                                                                                     |
| ----------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `setListEditing("all")`                               | the webapp, at startup (the default) | every field `editableFieldsOf` allows edits in its cell; a resource takes fields out with `readOnlyFields` |
| `setListEditing("named")`                             | the webapp, at startup               | a cell edits only when its resource names the field in `cellFields`                                        |
| `cellFields` export                                   | `src/resources/<name>/index.ts`      | the fields whose cells edit (`["price_amount", "position"]`)                                               |
| `readOnlyFields`, `editSchema`, `lifecycle`, `writes` | `src/resources/<name>/index.ts`      | what may be edited at all; a named cell never edits past them                                              |

`cellEditableFieldsOf(d)` answers it. A field named in `cellFields` that the record could not edit either (a
status only a verb moves, a field the update schema refuses, a resource that is `verbs-only`) stays read-only.
The record page is not affected by `cellFields` or the switch: it keeps editing every field
`editableFieldsOf` allows.

A webapp that runs a live business picks `"named"`: a mis-click that changes a price costs more than the extra
click to open the record, so editing in the list is offered only where it was meant.

A field that edits in most rows but not in some (a price kept on each variant of a product that has them, an
amount fixed once a document is posted) says so per row with its editor's `locked`:
`editors: { price: { locked: (row) => (row.has_variants ? "Harga diatur per varian" : undefined) } }`. A locked
row shows the value read-only with the reason as the cell's title, and the phone's edit sheet leaves the field out
for that row; every other row edits as usual.

## 2. The keyboard and the mouse

| Act                                     | What happens                                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Click, or Enter or F2 on a focused cell | opens the editor (every editable cell is a `role="button"` with `tabIndex=0`)                     |
| Enter                                   | saves and closes; focus goes back to the cell                                                     |
| Escape                                  | puts the value back and closes                                                                    |
| Tab / Shift+Tab                         | saves and opens the next / previous editable cell in the table, row by row                        |
| Ctrl/Cmd+Enter                          | saves long text (Enter writes a new line there)                                                   |
| Leaving the editor (blur)               | saves what it holds, for every kind; moving into its own popup is not leaving                     |
| A click in the cell or its editor       | belongs to the editor: it never opens the record panel (`data-cell-editor`, `data-editable-cell`) |

The table marks itself `data-cell-grid`; Tab looks for the cells marked `data-editable-cell` inside it.

## 3. A save

Every save goes through `useFieldCommit(descriptor)`, the same hook as the record page's in-place rows, so one
act has one behaviour:

1. **Shown at once.** Every cached read of the record (the list pages, the record) is patched before the
   request leaves, so the cell closes on its new value.
2. **PATCH** of only the fields that changed.
3. **Saved:** the change is journalled and the app's toast says what changed, with **Undo**
   (`undoJournal`, `useUndoAction`). The toast is the app's own (`toastStore`), drawn by `ToastHost`, which a
   webapp mounts once beside its app (`main.tsx`): a near-black pill at the foot of the screen, above any
   floating bar, never an English Mantine notification.
4. **Refused:** every cached read goes back, and the editor reopens on what was typed with the service's word
   for the field (`toApiError().fieldErrors`) under it, ringed in red. Nothing goes to a toast.

A value the schema refuses before anything is sent keeps the editor open with the reason the same way.

## 4. Editors per kind

| Kind                             | Editor           | Notes                                                                                                                                                             |
| -------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `string`                         | `StringCell`     | a picture field (`*_url`, `*_image`, …) opens the upload dialog instead, and shows its thumbnail                                                                  |
| `text`                           | `TextCell`       | Ctrl/Cmd+Enter saves                                                                                                                                              |
| `number`                         | `NumberCell`     | the schema's `max` caps it                                                                                                                                        |
| money (`isMoneyField`)           | `CurrencyCell`   | the currency's own decimals: rupiah has none; a row's `currency` wins over the configured one                                                                     |
| percent                          | `PercentCell`    | typed as a percent, kept as the field stores it: `editors.<f> = { percent: "fraction" \| "percent" \| "bps" }`; a `*_bps` field is basis points without saying so |
| `boolean`                        | a switch         | saves when flipped, Undo in the toast; flips back on a refusal                                                                                                    |
| `enum`                           | `EnumCell`       | choosing saves; a required field offers no clear button                                                                                                           |
| `relation`                       | `RelationCell`   | a loader while its options load                                                                                                                                   |
| `date`                           | `DateCell`       | choosing a day saves                                                                                                                                              |
| date-time (`dateOnly === false`) | `DateTimeCell`   | the shared `DateTimeInput`: the store's zone (`setTimezone`), labelled ("WIB"), stored as a UTC instant                                                           |
| `json`, or `mode: "dialog"`      | `CellEditDialog` | the record form's own input for the field, in a dialog                                                                                                            |

Cell fields share one token (`celledit/cellEditor.module.css`): 32px tall, radius 10, the well fill, a 2px
indigo ring on focus and a red one on an error. Each editor has a minimum width so its words fit
(`EDITOR_MIN_WIDTH`: a select 160, a date-time 240 (it carries its zone label), money 140).

## 5. On a phone

Under 640px of its own width the table draws phone rows, and **nothing edits inside a row** but a yes/no switch,
which flips in place there too, on the row's controls line ([list-anatomy §6](list-anatomy.md#6-phone-rows)). A row
with something else to change carries an explicit **Ubah** button (`DataTable` `rowEdit`), which opens `CellEditSheet`:
the row's editable fields (and its children's editable values, below) as labelled 44px fields in the
`BottomSheet`, built from the same editors. Nothing is saved until **Simpan**; then the row's changed fields go
in one save with Undo, and a refusal keeps the sheet open with the reason under its field.

## 6. A child's value (nested rows)

A nested column (a product's variants, `NestedRows.columns`) edits a child's value in its cell when it has
`edit` (`NestedCellEdit`): `kind` (`"money"` or `"number"`), `value(child)`, an optional `locked(child)` reason,
and `save({ child, row, next, before })`, which writes it through the resource's own call (a PATCH of the
variant, a stock adjustment by the difference). Same frame, keyboard and toast; Undo calls `save` with the two
values swapped.

## 7. Writing your own editor

A resource can take a field's editing over with `editors: { <field>: { component: MyCell } }`. The component
sits in the same `CellEditorFrame` as the built-in editors, so it gets the keyboard, the blur rule, the click
guard, the error under the field and the layout without doing anything. It reads what it needs from
`useCellEditor()`:

| From `useCellEditor()` | What it is                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `draft`, `setDraft(v)` | what the editor holds; `setDraft` changes it without saving                                  |
| `commit(v?)`           | save `v`, or the draft; `commit(undefined, { move: 1 })` saves and opens the next cell       |
| `pick(v)`              | a value chosen from a list: saved at once in a cell, held in the phone's sheet               |
| `cancel()`             | put the value back                                                                           |
| `error`, `pending`     | the reason the last save was refused; a save in flight                                       |
| `variant`              | `"cell"` or `"sheet"`                                                                        |
| `fieldProps`           | spread on a Mantine input: the cell token, size, `autoFocus`, `aria-invalid`, the error ring |

The same values also arrive as props (`CustomCellEditorProps`: `value`, `draft`, `setDraft`, `commit`,
`cancel`, `error`, `pending`, `field`, `meta`, `row`, `descriptor`).

### Worked example: a quantity stepper

```tsx
// src/resources/<name>/QtyStepperCell.tsx
import { ActionIcon, Group, NumberInput } from "@mantine/core";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { useCellEditor } from "@/components/datatable/celledit/CellEditorFrame";
import { useT } from "@/lib/i18n";

export function QtyStepperCell() {
  const t = useT();
  const { draft, setDraft, fieldProps } = useCellEditor();
  const n = Number(draft ?? 0);
  return (
    <Group gap={4} wrap="nowrap">
      <ActionIcon variant="default" aria-label={t("common.less")} onClick={() => setDraft(n - 1)}>
        <IconMinus size={14} />
      </ActionIcon>
      <NumberInput {...fieldProps} value={n} onChange={setDraft} hideControls w={72} />
      <ActionIcon variant="default" aria-label={t("common.more")} onClick={() => setDraft(n + 1)}>
        <IconPlus size={14} />
      </ActionIcon>
    </Group>
  );
}

// src/resources/<name>/index.ts
export const editors = { qty: { component: QtyStepperCell } } as const;
```

Clicking the buttons stays inside the editor (no save, no row panel); Enter saves the stepped number, Escape
puts it back, Tab saves and moves on, and a refusal shows under the stepper. The fixture test
`src/components/datatable/celledit/customEditor.test.tsx` runs this example.

## 8. Format tokens for the same fields

The list shows what the cell edits with the `formats` tokens (`format-tokens.md`): `currency`, `percent` (a
fraction), `pct` (a plain percent) and `bps` (basis points).
