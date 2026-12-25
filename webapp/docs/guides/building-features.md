# Building features

**Goal:** customize how an entity looks and behaves in the admin — default columns, inline
editing, reference (relation) columns, list-cell formatting, and grouped form sections.

**When to use:** almost always. Every entity is already auto-derived into a working CRUD screen
([ARCHITECTURE §5](../ARCHITECTURE.md#5-auto-derivation-schema--resource)). You don't scaffold a
feature; you **customize** the entity with a few small exports.

> **The Tier-1 knobs.** §1–§3 below are the everyday three; §4 (`formats`) and §5
> (`fieldGroups`) are the formatting/layout knobs. All are optional pure data.
>
> | Export                       | Drives                                 | Guide                                               |
> | ---------------------------- | -------------------------------------- | --------------------------------------------------- |
> | `listSchema`                 | default list columns                   | §1                                                  |
> | `readOnlyFields` / `editors` | narrow or override direct cell editing | §2                                                  |
> | `includes`                   | reference label columns                | §3                                                  |
> | `formats`                    | list-cell display formatting           | §4 → [format-tokens](../reference/format-tokens.md) |
> | `fieldGroups`                | grouped form sections + input choice   | §5 → [grouped-form-fields](grouped-form-fields.md)  |

## Where customization lives

Per-resource config lives in its own **user-owned** folder, discovered by `src/resources/index.ts`
(no registration step):

```ts
// src/resources/<resource-name>/index.ts   ← folder name = the resource's route key (kebab-case)
import { productSchema } from "@/generated/backbone/domain/entity/Product.schema";

// Re-export the schema this config customizes (used by `.pick()` below + the guard tests).
export const schema = productSchema;

export const listSchema = schema.pick({
  /* … */
}); // §1
export const readOnlyFields = [
  /* … */
] as const; // §2
export const editors = {
  /* … */
} as const; // §2
export const includes = [
  /* … */
] as const; // §3
export const formats = {
  /* … */
}; // §4
export const fieldGroups = [
  /* … */
]; // §5
```

The **folder name is the resource key** (kebab-case, module-prefixed on collision), the same name
the descriptor carries. All five exports are **optional**; omit
one and you get its sensible default. Because this folder is outside `src/generated/`, it's never
touched by `pnpm schema:gen`.

> **Migration note.** These knobs previously lived in the generated schema's
> `// <<< CUSTOM … // END CUSTOM` block (as `<entity>ListSchema`, `<entity>FieldGroups`, …). That
> location still works as a **fallback** — `src/resources/index.ts` prefers the folder and falls
> back to the generated export — but the folder is the canonical home. New customization goes in
> `src/resources/<name>/`, not the schema file.

---

## 1. Default list columns

Export `listSchema` as a Zod `.pick()` of the entity schema. Its keys (in order) become
the **default-visible** columns; every other column starts hidden but is still reachable via the
toolbar's "manage columns".

```ts
export const listSchema = schema.pick({
  name: true,
  price: true,
});
```

- **Absent →** all columns shown (no curation).
- Type-safe: rename or remove a field in the schema and this `.pick()` becomes a compile error —
  your safety net after a schema change.
- Bonus: when set, the list only **fetches** these columns (`?fields=` projection), so payloads
  shrink. The engine automatically keeps `id`, include relations, and editable fields in the
  projection.

Only compact scalar kinds become columns (string/number/boolean/enum/date). `text`, `uuid`,
`relation`, and `json` are excluded — see [reference/field-kinds.md](../reference/field-kinds.md).
For relations, use **includes** (§3).

---

## 2. Direct-editable cells

**Nothing to author — editing is on** (unless the webapp asks for named cells, below). Every field the
update schema accepts is editable in its list cell: a click, or Enter or F2 on the focused cell, opens the
editor for its kind, and the save goes through `useFieldCommit` — the value shows at once, one PATCH carries
the field, the toast offers Undo, and a refusal puts the value back with the reason under the field.

| kind     | editor                                                                                |
| -------- | ------------------------------------------------------------------------------------- |
| string   | text input; a picture field (`*_url`, `*_image`) opens the upload dialog instead      |
| text     | long text; Ctrl/Cmd+Enter saves                                                       |
| number   | number, money (the currency's own decimals) or percent (`fraction`, `percent`, `bps`) |
| boolean  | a switch that saves when flipped, with Undo                                           |
| enum     | select; a required one has no clear button                                            |
| date     | date picker; a date-time uses the shared picker in the store's zone ("WIB")           |
| relation | dropdown of related records (writes the FK)                                           |
| json     | **dialog** — no cell is that big                                                      |

Keyboard: Enter saves, Escape puts back, Tab / Shift+Tab save and open the next / previous editable cell,
leaving the editor saves. On a phone nothing edits in a row: "Ubah" opens an edit sheet. The full contract,
and how to write an editor of your own, is [reference/cell-editors](../reference/cell-editors.md).

The policy is `editableFieldsOf` in `src/crud/editability.ts`: patchable, minus audit plumbing
(`id`, `metadata`, `created_at`, …), minus opaque identifiers (a uuid pointing at nothing this app
can show), minus what the resource takes out. `cellEditableFieldsOf` narrows it for list cells.

**Name the cells that edit** with `cellFields`. Under `setListEditing("named")` (a webapp that runs a live
business) only these cells edit; under the default `"all"` naming them narrows the list the same way. The
record page keeps editing every editable field either way:

```ts
export const cellFields = ["price_amount", "position", "starts_at"] as const;
```

**Narrow it** with `readOnlyFields` — a value the record owns but a user must not retype:

```ts
export const readOnlyFields = ["posted_total", "gateway_ref"] as const;
```

**Override how one field is edited** with `editors`:

```ts
export const editors = {
  spec: { mode: "dialog", input: "json" }, // open a modal, render the JSON input in it
  swatch: "color", // shorthand for { input: "color" }
  rate: { percent: "fraction" }, // edit a 0..1 number as a percent
  qty: { component: QtyStepperCell }, // a custom editor in the shared frame
} as const;
```

- `mode` — `"inline"` edits in the cell, `"dialog"` opens a modal over the row. Absent → the kind
  decides.
- `input` — an [input token](../reference/input-tokens.md), rendered by the **dialog** (the in-row
  editors are per-kind and ignore it).
- `percent` — how a number field stores its percent; a `*_bps` field is basis points without saying so.
- `component` — a custom editor. It sits in `CellEditorFrame` like the built-in ones, so it gets the
  keyboard, the click guard and the error display, and reads its draft from `useCellEditor()`
  ([cell-editors §7](../reference/cell-editors.md#7-writing-your-own-editor)).

- **Read-only everywhere** → list every field in `readOnlyFields`, or set an explicit
  `editSchema` whitelist (`.pick()`) when a resource wants to name the editable fields itself (that one
  governs the record page too).
- For a **relation**, list its **FK** (`category_id`), not the relation name. The editor renders on
  the include column and writes the chosen record's id back to the FK.
- A save PATCHes only the changed field (`useFieldCommit`, shared with the record page). The full form
  uses PUT — see [data-and-transport](data-and-transport.md#put-vs-patch).
- An editable field is automatically kept in the `?fields=` projection so the editor has a value.

Per-kind editors live in `src/components/datatable/celledit/` (the frame is `CellEditorFrame.tsx`, the
dialog `CellEditDialog.tsx`, which reuses the form engine's input resolution); the cell is
`EditableCell.tsx`, the phone sheet `CellEditSheet.tsx`, and which field gets which mode is
`src/crud/editability.ts`.

---

## 3. Reference (relation) columns

By default a FK like `category_id` renders as a raw uuid. Export `includes` to expand the
FK server-side (`?include=`) and show a **label** from the related record instead.

```ts
export const includes = [
  { name: "category", fk: "category_id", resource: "category", label: "name" },
  { name: "owner", fk: "owner_id", resource: "user", label: "displayName" },
] as const;
```

| Field      | Meaning                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| `name`     | Relation key. Sent as `?include=<name>` (camelCased on the wire). Also the column id.                         |
| `fk`       | The local FK column (snake_case). The filter/editor targets this.                                             |
| `resource` | The target's **registry key** (kebab-case). Used to fetch options for the relation filter/editor and to link. |
| `label`    | Field on the hydrated related object to display. **camelCase** — see the gotcha below.                        |

- **Absent →** FKs render as raw uuids.
- A reference shown by the shared `ReferenceValue` (the record's context pane, a reference field, a linked-from
  filter) reads its target by id. While that read is under way it draws a dim bar (a skeleton, announced to assistive
  technology as "Loading") where the label will stand, never the first characters of the id; the label, and its link,
  take its place once the record is known. The shortened id is only the fallback for a target that cannot be read or
  has nothing readable to name it by.
- Include columns are **filterable** (filter by the related record) and, if the FK is in
  `editableFields` (§2), **inline-editable** (dropdown of related records).

---

## 4. List-cell formatting

By default a cell renders by its kind (a `number` named like money → currency, a `date` → locale
date, …). Export `formats` — a `Record<field, token | fn>` — to override that, or to add a
**virtual computed column**.

```ts
export const formats = {
  total_amount: "currency", // token
  discount_rate: "percent", // token (0.15 → 15%)
  created_at: "datetime", // token
  full_name: (_v, row) => `${row.first_name} ${row.last_name}`, // virtual column
};
```

- **Absent →** the name/kind heuristic. An explicit entry **always wins** and renders even for
  empty values.
- A key that **is** a schema field reshapes that column in place; a key that **isn't** becomes a
  display-only column (no sort/filter) appended after the real columns.
- Full token list + rules: [reference/format-tokens](../reference/format-tokens.md).

---

## 5. Grouped form sections

By default the create/edit/detail form is one flat 2-column grid. Export `fieldGroups` to split it
into titled Mantine `<Fieldset>` sections and pin a specialized **input** per field (string tokens
keep the data terse and guard-testable).

```ts
export const fieldGroups = [
  { title: "Identity", fields: ["name", { name: "sku", input: "barcode" }] },
  { title: "Pricing", fields: [{ name: "price", input: "currency" }, "discount_rate"] },
];
```

- **Absent →** the flat grid. Validation always stays in the generated Zod schema — groups control
  layout + input choice only.
- Full recipe: [grouped-form-fields](grouped-form-fields.md). Token list:
  [input-tokens](../reference/input-tokens.md).

---

## Worked example: Product

```ts
// src/resources/product/index.ts
import { productSchema } from "@/generated/backbone/domain/entity/Product.schema";

export const schema = productSchema;
export const listSchema = schema.pick({
  name: true,
  price: true,
});
export const readOnlyFields = ["sku"] as const;
export const editors = {
  attributes: { mode: "dialog", input: "json" },
} as const;
export const includes = [
  { name: "category", fk: "category_id", resource: "category", label: "name" },
] as const;
```

Result in the app, with **zero** other changes: the Products list shows Name / Price
/ Category (as a category name, not a uuid); Name, Price, Active and Status are single-click
editable (SKU is not, because the resource took it out); Attributes opens a JSON dialog; the
Category column filters by category and edits via a searchable dropdown; all other fields are
hidden-but-toggleable.

---

## Gotchas

- **Relation `label` is camelCase** (`displayName`, not `display_name`). Hydrated `?include=`
  objects are nested values, which the shallow casing bridge leaves camelCase
  ([ARCHITECTURE §4](../ARCHITECTURE.md#4-transport--the-casing-bridge)).
- **`resource` is the registry key**, the kebab-case route name (e.g. `product-variant`), not the
  table name — and **also the config folder name**. Check `src/resources/index.ts` naming or the
  URL in the app.
- The config folder is **user-owned** — `pnpm schema:gen` never touches `src/resources/`, so there
  are no markers to stay inside.
- These five knobs cover the vast majority of needs. For a bespoke cell, input, or whole screen,
  use the descriptor overrides — see [custom-screens](custom-screens.md).

## Next

- [datatable](datatable.md) — filters, sort, search, bulk, export
- [grouped-form-fields](grouped-form-fields.md) — group the form into sections (knob §5)
- [reference/field-kinds](../reference/field-kinds.md) — how each kind renders/edits/filters
- [reference/format-tokens](../reference/format-tokens.md) · [reference/input-tokens](../reference/input-tokens.md) — token catalogs
- [reference/resource-descriptor](../reference/resource-descriptor.md) — every descriptor field
