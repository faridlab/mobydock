# Reference: display format tokens (`formats`)

How a **list cell** is rendered. The 5th Tier-1 knob (`formats`) overrides the
default name/kind presenter with either a named **token** or a `(value, row) => ReactNode`
function. It is the read-only mirror of [input tokens](input-tokens.md) (which drive the
form/detail side).

Source of truth: [`src/crud/formatTokens.tsx`](../../src/crud/formatTokens.tsx) (the registry) and
[`src/crud/columns.tsx`](../../src/crud/columns.tsx) (`defaultCell` / `buildColumns`, where it's
applied).

---

## Authoring

Add a `formats` export to the resource's config folder — a `Record<fieldName, token | fn>`:

```ts
// src/resources/order/index.ts
export const formats = {
  total_amount: "currency", // token
  discount_rate: "percent", // token
  created_at: "datetime", // token
  // virtual column (key is NOT a schema field) — computed from the whole row:
  customer_name: (_v, row) => `${row.first_name} ${row.last_name}`,
};
```

A function may return a **node**, not only words: on a real field as well as on a virtual column, the list draws
the element it returns as it is (a figure with a low-stock flag, a link), in the table and on the phone row. What it
returns as text (a string or a number) stays the cell's words, which sorting and search read; a node is drawn only.

`src/resources/index.ts` reads it into `descriptor.formats`; no registration step. The
[`entity-formats` guard test](../../src/__tests__/entity-formats.test.ts) fails the build if a value
is neither a function nor a known token name — your safety net against typos. (A `<entity>Formats`
export in the generated schema's CUSTOM block still works as a legacy fallback.)

> **Function formatters can return JSX.** The config folder is user-owned React-capable code, so a
> formatter may return a `<Badge>` or a link. For a heavy custom cell, the config folder's
> `columns[].cell` ([custom-screens](../guides/custom-screens.md)) is still the cleaner home.

---

## Tokens

Every token resolves through `@/lib/format`, so currency/number/date rendering stays consistent
across the whole panel. Currency + locale are configurable via `VITE_CURRENCY` / `VITE_LOCALE`
(`src/lib/config.ts`), so output varies by project. `null` / `""` render as `"-"`.

| Token      | Input → output (default en/USD) | Notes                                                                                         |
| ---------- | ------------------------------- | --------------------------------------------------------------------------------------------- |
| `currency` | `15000` → `$15,000`             | Locale/currency-driven (`formatCurrency`), no decimals. Same as the money-name heuristic.     |
| `number`   | `1500.5` → `1,500.5`            | Locale grouped number (`formatNumber`).                                                       |
| `percent`  | `0.15` → `15%`                  | Value is a **0..1 fraction**; multiplied by 100.                                              |
| `pct`      | `12.5` → `12,5%`                | Value is already a percent (0..100).                                                          |
| `bps`      | `1250` → `12,5%`                | Value is in **basis points** (a `*_bps` column); a `*_bps` number reads this way unformatted. |
| `date`     | ISO → `02 Jun 2026`             | Date only (`formatDate`).                                                                     |
| `datetime` | ISO → `02 Jun 2026, 14:30`      | Date + time (`formatDateTime`).                                                               |
| `relative` | ISO → `2 hours ago`             | Relative-to-now (`formatRelative`).                                                           |
| `markdown` | Markdown → its plain words      | The words of a Markdown text on one line, its marks gone (`markdownText`); HTML stays text.   |

An unknown token string falls back to `String(value)` (no throw) — but the guard test will flag
it, so unknown tokens shouldn't reach production.

## Function formatters

```ts
(value: unknown, row: T) => ReactNode;
```

- `value` is the cell's own field value; `row` is the full (snake_case) row object.
- For a **virtual column** (a key that is not a schema field) `value` is `undefined` — derive
  everything from `row`.

---

## Precedence & placement

- **An explicit `formats` entry always wins** over the name/kind heuristic in `defaultCell`, and
  it is applied **even for empty values** (so a computed formatter still renders). See
  `defaultCell` in [`columns.tsx`](../../src/crud/columns.tsx).
- The same presenter is reused as the **read-only view of an inline-editable cell** — formatting a
  field in `editableFields` keeps the formatted look until you click to edit.
- **Real field** → the format reshapes that column in place (keeps its `listFields` position,
  sort, filter).
- **Virtual field** (key not in the schema) → a **display-only** column with **no sort/filter**,
  appended after the real columns in declaration order.

## Relationship to the other knobs

| Knob             | Side                       | Reference                                                                                 |
| ---------------- | -------------------------- | ----------------------------------------------------------------------------------------- |
| `formats`        | list cells (read)          | this page                                                                                 |
| `fieldGroups`    | form/detail inputs (write) | [input tokens](input-tokens.md) · [grouped-form-fields](../guides/grouped-form-fields.md) |
| `columns[].cell` | list cell returning JSX    | [custom-screens](../guides/custom-screens.md)                                             |

## See also

- [building-features §4](../guides/building-features.md#4-list-cell-formatting) — the authoring recipe in context.
- [field-kinds](field-kinds.md) — the default presenter a format overrides.
- [resource-descriptor](resource-descriptor.md) — the `formats` field on the descriptor.
