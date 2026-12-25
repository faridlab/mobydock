# Reference: FieldKinds

Every Zod field is classified into one **`FieldKind`** by `classify` in `src/crud/introspect.ts`.
The kind drives the presenter (list cell), the form input, the filter editor, and the inline editor.

## Detection (in order)

| Kind       | Detected when                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `number`   | `ZodNumber`                                                                                                    |
| `boolean`  | `ZodBoolean`                                                                                                   |
| `date`     | `ZodDate`, or `ZodString` with a `datetime`/`date` check                                                       |
| `enum`     | `ZodEnum` / `ZodNativeEnum` (carries `enumValues`)                                                             |
| `json`     | `ZodRecord` / `ZodObject` / `ZodArray` / `ZodMap` / `ZodTuple`                                                 |
| `uuid`     | `ZodString` with a `uuid` check **and** name does **not** end in `_id`                                         |
| `relation` | `ZodString` with a `uuid` check **and** name **ends in** `_id`                                                 |
| `text`     | `ZodString` whose name matches `description\|note\|notes\|address\|content\|bio\|remark`, or `max(len) >= 200` |
| `string`   | any other `ZodString` (fallback)                                                                               |

## How each kind renders & edits

| Kind       | List column?                | Presenter (`defaultCell`)                    | Form input (`fieldRegistry`)    | Filter (`filter/`) | Inline editor (`celledit/`)            |
| ---------- | --------------------------- | -------------------------------------------- | ------------------------------- | ------------------ | -------------------------------------- |
| `string`   | ✅                          | text                                         | `RHFTextInput`                  | `StringEditor`     | `StringCell`                           |
| `text`     | ❌ (forms/detail only)      | text                                         | `RHFTextarea`                   | `StringEditor`     | `TextCell`                             |
| `number`   | ✅                          | `formatCurrency` if money-named, else number | `RHFNumberInput`                | `NumberEditor`     | `NumberCell`                           |
| `boolean`  | ✅                          | Badge Active/Inactive                        | `RHFSwitch`                     | `BooleanEditor`    | toggle (in `EditableCell`)             |
| `enum`     | ✅                          | Badge (humanized)                            | `RHFSelect` (from `enumValues`) | `EnumEditor`       | `EnumCell`                             |
| `date`     | ✅                          | `toLocaleDateString(LOCALE)`                 | `RHFDateInput`                  | `DateEditor`       | `DateCell`                             |
| `uuid`     | ❌                          | raw string                                   | `RHFTextInput`                  | `StringEditor`     | — (read-only)                          |
| `relation` | ❌ (shown via **includes**) | —                                            | `RHFAsyncSelect`                | `RelationEditor`   | `RelationCell` (on the include column) |
| `json`     | ❌                          | —                                            | —                               | —                  | — (read-only)                          |

Notes:

- **List columns** = `columnFields()` keeps only compact scalars; it drops `text`, `uuid`, `relation`,
  `json` (and audit fields like `id`, `created_at`). Relations surface as **include columns**
  ([building-features §3](../guides/building-features.md#3-reference-relation-columns)).
- **Money formatting**: a `number` field whose name matches `price|amount|total|fee|cost|balance|
  subtotal` renders as currency (`src/lib/format.ts` `formatCurrency`, controlled by `VITE_LOCALE` /
  `VITE_CURRENCY`).
- **Typed dates** follow the interface language (`src/lib/dates/parseTypedDate.ts`): a date typed as numbers is
  day-first in Indonesian (`03/02/1990` is 3 February 1990) and month-first in English (March 2, 1990);
  `YYYY-MM-DD`, a year typed first, and a month written as a word (`3 Feb 1990`, `3 Februari 1990`) read the same in
  both. Text that names no real day (31 February, a two-digit year, a month a reading does not have) is refused,
  and the field keeps what it held. This is the form's date field (`RHFDateInput`, also on the record page) and an
  action's date field; the other date controls are pickers, which take no typing.
- **Inline-editable kinds** are `string`, `text`, `number`, `boolean`, `enum`, `date`, plus `relation`
  (edited on its include column). `uuid` and `json` are never inline-editable.
- **`humanize`** turns `snake_case`/`camelCase` field names into "Title Case" and strips a trailing
  `_id` for labels.
