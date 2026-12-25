# Grouped form fields (`fieldGroups`)

**Goal:** organize an entity's create/edit/detail form into titled **sections** (Mantine
`<Fieldset>`) and pin a **specialized input** per field — without writing any React.

**When to use:** any entity whose flat 2-column form is long or mixes unrelated fields, or where
a field needs a specific input (currency, NPWP, date range, …) the auto-resolver wouldn't pick.

This is the 4th Tier-1 knob. Validation stays in the generated Zod schema — groups only control
**layout and input choice**, never the rules ([CLAUDE.md §2/§5](../../CLAUDE.md)).

---

## Where it lives

In the resource's user-owned config folder:

```ts
// src/resources/<resource-name>/index.ts
export const fieldGroups = [
  {
    title: "Section name",
    description: "optional subtitle",
    fields: [
      /* … */
    ],
  },
];
```

`src/resources/index.ts` reads it into `descriptor.groups`. **Absent → the old flat grid.** (The
legacy location — a `<entity>FieldGroups` export in the generated schema's CUSTOM block — still
works as a fallback; see [building-features § Where customization lives](building-features.md#where-customization-lives).)

## Field items

Each entry in `fields` is either:

- a **bare field name** — `"monthly_fee"` — the input is auto-resolved (name regex → kind), or
- an **object** to pin behavior:

  ```ts
  { name: "monthly_fee", input: "currency" }   // pin an input token
  { name: "outlet_id", dependsOn: "provider_id" }  // cascading relation (filtered/enabled by a sibling)
  ```

`input` is a **string token** resolved by [`inputTokens.tsx`](../../src/crud/inputTokens.tsx) — see
the full list in [reference/input-tokens.md](../reference/input-tokens.md). `dependsOn` is the
cascading-reference mechanism (see `RelationConfig.dependsOn` in `types.ts`): the child stays
disabled until the parent has a value, then its options are filtered by it; changing the parent
clears the child.

---

## Worked example

```ts
// src/resources/contract/index.ts (abbreviated)
export const fieldGroups = [
  {
    title: "Parties",
    fields: ["provider_id", { name: "corporate_id", input: "readOnlyCode" }],
  },
  {
    title: "Terms",
    description: "Pricing and duration",
    fields: [
      { name: "monthly_fee", input: "currency" },
      { name: "discount_rate", input: "percentage" },
      "start_date",
      "end_date",
    ],
  },
  { title: "Notes", fields: [{ name: "remarks", input: "notes" }] },
];
```

In the app, with zero other changes: the Contract create/edit form renders three titled
`<Fieldset>` sections with the right specialized inputs; the **detail page** renders the same
sections read-only.

## Rendering rules (from `CrudForm.tsx`)

- Sections render in declared order; each is a Mantine `<Fieldset legend>` (disabled on the
  read-only detail view).
- A formable field listed in **two** groups renders in the **first** (first-group-wins dedupe).
- Any formable field you **didn't** list falls into an auto-appended **"Other"** section — so a
  new schema field never silently disappears.
- `json` and audit fields (`id`, `created_at`, …) are auto-excluded — omit them.

## Guard test

[`field-groups.test.ts`](../../src/__tests__/field-groups.test.ts) runs over every entity that
exports `fieldGroups` (from its `src/resources/<name>/` config, or the legacy CUSTOM-block export)
and asserts: every formable field is grouped exactly once, no phantom field names, no duplicates,
and every `input` token is valid. Entities **without** the export are skipped (green), so adoption
is incremental. Add the export and the test ratchets that entity's coverage.

---

## Adding a brand-new input

If no existing token fits, add one to the registry — see
[input-tokens § Extending](../reference/input-tokens.md#extending-add-a-new-token-engine-maintainers).
For a one-off input that needs runtime `options` (a custom enum/relation select), export `fields`
from the resource's config folder instead ([custom-screens](custom-screens.md)).

## See also

- [plan/ui/91-record-vocabulary](../plan/ui/91-record-vocabulary.md) — **what to name a
  section, and what its description says.** This guide covers the mechanics; that one
  covers the words, and the guard test enforces them.
- [reference/input-tokens](../reference/input-tokens.md) — every token and the resolution precedence.
- [forms-and-detail](forms-and-detail.md) — the form/detail screens overall.
- [building-features](building-features.md) — the other four Tier-1 knobs + where config lives.
