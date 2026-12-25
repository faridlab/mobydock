# Reference: form input tokens

How a **form/detail field** is rendered. A field can pin a specialized input by **string token**
(not a component reference) — terse, guard-testable config. This is the form-side mirror of
[display format tokens](format-tokens.md) (the list-cell side).

Source of truth: [`src/crud/inputTokens.tsx`](../../src/crud/inputTokens.tsx) (`INPUT_TOKENS`,
`resolveInputToken`, `INPUT_TOKEN_NAMES`). Tokens are consumed by `fieldGroups` — see
[grouped-form-fields](../guides/grouped-form-fields.md) for the authoring recipe.

---

## How a token is used

Inside a field group, give a field an `input` token:

```ts
// src/resources/contract/index.ts
export const fieldGroups = [
  { title: "Parties", fields: ["provider_id", { name: "tax_id", input: "npwp" }] },
  {
    title: "Terms",
    fields: [
      { name: "monthly_fee", input: "currency" },
      { name: "discount_rate", input: "percentage" },
    ],
  },
];
```

The engine resolves the token to a component at render time via `resolveInputToken`. The
[`field-groups` guard test](../../src/__tests__/field-groups.test.ts) rejects an unknown token.

## Resolution precedence

`CrudForm` picks a field's input component in this order (first match wins):

1. **`descriptor.fields[].input`** — a component exported as `fields` from the resource's config folder (full escape hatch).
2. **Group token** — the `input` string on a `fieldGroups` item (this registry).
3. **Field-name regex** — `resolveDomainInput` in [`domainFieldInputs.tsx`](../../src/crud/domainFieldInputs.tsx) (auto-picks by name).
4. **Kind switch** — `renderField` in [`fieldRegistry.tsx`](../../src/crud/fieldRegistry.tsx), by `FieldKind` ([field-kinds](field-kinds.md)).

Pin a token (step 2) only when the auto-resolution (3/4) wouldn't choose the right input.

---

## Available tokens

Each token maps to an `RHF*` wrapper adapted to `CrudFieldInputProps` via `adapt()`. Grouped as in
the source.

### Indonesian / identity

| Token         | Input                      |
| ------------- | -------------------------- |
| `nik`         | NIK (16-digit national ID) |
| `npwp`        | NPWP (tax ID)              |
| `plateNumber` | vehicle plate number       |
| `postalCode`  | postal code                |

### Contact

| Token          | Input            |
| -------------- | ---------------- |
| `email`        | email            |
| `phone`        | Indonesian phone |
| `url`          | URL              |
| `ipAddress`    | IP address       |
| `socialHandle` | social handle    |

### Financial / numeric

| Token           | Input                                           |
| --------------- | ----------------------------------------------- |
| `currency`      | currency amount (locale/`VITE_CURRENCY`-driven) |
| `percentage`    | percentage                                      |
| `weight`        | weight                                          |
| `dimension`     | dimension                                       |
| `temperature`   | temperature                                     |
| `rating`        | star rating                                     |
| `quantity`      | quantity stepper                                |
| `bankAccount`   | bank account                                    |
| `discountCode`  | discount code                                   |
| `invoiceNumber` | invoice number                                  |

### Codes / security

| Token          | Input                          |
| -------------- | ------------------------------ |
| `barcode`      | barcode                        |
| `otp`          | one-time-password              |
| `password`     | password (with strength meter) |
| `cron`         | cron expression                |
| `color`        | color picker                   |
| `readOnlyCode` | read-only system code          |

### Temporal

| Token            | Input                  |
| ---------------- | ---------------------- |
| `date`           | date                   |
| `dateTime`       | date + time            |
| `time`           | time                   |
| `dateRange`      | date range             |
| `operatingHours` | weekly operating hours |

### Text & misc

| Token            | Input                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`           | single-line text                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `textarea`       | multi-line text                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `number`         | number                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `switch`         | boolean switch                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tags`           | tag list                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `notes`          | notes (textarea + character counter)                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `markdown`       | Formatted text saved as Markdown: a toolbar for bold, italic, two heading sizes and lists; no links, images, code or HTML. An opened value is saved back unchanged until it is edited. For a text column a store renders safely and strips to plain text where formatting has no place (a product description)                                                                                                                                                                    |
| `markdownSource` | A long Markdown text kept exactly as typed: a tall box (16 rows), a small toolbar that writes bold, italic, two heading sizes, lists and a link, and a Preview tab. Anything Markdown can say (a table, a quote) survives an edit. For a page body a store renders as Markdown                                                                                                                                                                                                    |
| `richText`       | Notion-like rich text — no toolbar; `#`/`-`/`>`/` ``` ` typing rules plus a formatting bubble on selection. Stores HTML, so pin it only on a column meant to hold markup (`body_html`, a long `body`/`content`), never on a capped `description`. A screen whose writers expect buttons renders `RichTextInput` with `toolbar`: a framed field with bold, italic, the two lists, a link (http, https or mailto only, checked by `linkHref`) and undo/redo, in place of the bubble |
| `name`           | person/business name                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `json`           | JSON editor                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `signature`      | signature pad                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `imageUpload`    | image upload (pre-wired to `POST /api/v1/bucket/uploads`)                                                                                                                                                                                                                                                                                                                                                                                                                         |

> The canonical list is `INPUT_TOKEN_NAMES` — if this table and the code disagree, the code wins.
> `imageUpload` is registered specially (`ImageUploadField`) because it needs the `onUpload` prop.

---

## Extending: add a new token (engine maintainers)

1. Build (or reuse) an RHF wrapper under `src/components/form/` exposing the standard
   `{ control, name, label, disabled }` props. (See an existing one, e.g. `NpwpInput.tsx`.)
2. Register it in `INPUT_TOKENS` in [`inputTokens.tsx`](../../src/crud/inputTokens.tsx), wrapping it
   in `adapt()` so it matches `CrudFieldInputProps`. If it needs an extra prop (like
   `imageUpload`'s `onUpload`), add a small wrapper component instead of an `adapt()` entry.
3. That's it — the new token name is now valid in any `fieldGroups`, and
   `INPUT_TOKEN_NAMES` (hence the guard test) picks it up automatically.

A token that needs runtime `options` (an enum/relation select) is **not** a good fit — wire those
per-field via `descriptor.fields[].input` (the config folder's `fields` export), where you can pass `options`.

## See also

- [grouped-form-fields](../guides/grouped-form-fields.md) — author `fieldGroups` (the consumer of tokens).
- [forms-and-detail](../guides/forms-and-detail.md) — how forms/detail render overall.
- [format-tokens](format-tokens.md) — the list-cell counterpart.
- [cell-editors](cell-editors.md) — how a list cell edits a value in place (the dialog there renders these inputs).
- [engine-internals](engine-internals.md) — `adapt`, `fieldRegistry`, `domainFieldInputs`.

### Markdown fields on the record

A field pinned to `markdown` or `markdownSource`, or given the `markdown` format, reads formatted on the record and in the side panel
(`MarkdownView`, `src/components/markdown/`): headings, lists, tables, bold, italic and safe links, with every word
drawn as text, so HTML in the value shows as its characters. It is edited from an Edit button, in a dialog with
room for a page, not in place in its row. In a list cell, the `markdown` format token gives its plain words on one
line.
