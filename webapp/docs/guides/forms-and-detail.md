# Forms & detail pages

**Goal:** understand the create/edit form and the detail view, and how to customize a field input.

Both are generic and schema-driven — no per-entity form code.

## Forms (create / edit)

Create is `src/crud/pages/RecordCreatePage.tsx` at `/<space>/<app>/<resource>/new`: it submits `useResourceCreate`
(POST). There is no separate edit screen: a record is edited in place on its detail screen
(`src/crud/pages/RecordDetailPage.tsx`), which saves with `useResourcePatch` (**PATCH**, changed
fields only).

The create screen's side card ("N of M fields are required…") and the line under its title ("Fill in what you
know now…") are drawn only when some field is optional; with every field required there is no "rest" to say
anything about, and both are left out. `?from=<id>` seeds the form from a record (Duplicate); `?parent=<id>` sets the
resource's tree field to that record (a tree row's "Add child"; ignored on a resource that is no tree).

On a touch screen (primary pointer coarse, nothing hovers; `isTouch` / `useTouch` in `src/lib/touch.ts`) a form leaves
out what points at a keyboard: the `esc` chip beside Cancel (`keycap()` in `src/components/keycap.tsx`, also used by
the confirm and notice dialogs and the bulk-edit sheet) and a number field's stepper arrows (the theme's
`NumberInput`, `controls.module.css`). Use `keycap("esc")` for any keyboard hint of your own: it is `undefined` on a
touch screen, which a button leaves out with its section.

`CrudForm.tsx` builds the fields:

- Fields come from `formFields(deriveFields(schema))` — the create or update schema
  (`descriptor.schema.create` / `.update`), excluding `json` and audit fields (id/created_at/…).
- **Validation** is the generated Zod schema, through `schemaResolver` (`src/crud/schemaErrors.ts`)
  in `useForm`. Each field's `fieldState.error?.message` is mapped to the Mantine input's `error`
  prop and shown inline; the words come from the error table below.
- **A refused save** puts each field error the service names on its field. Whatever the form
  cannot show on a field — a whole-record rule ("the entries do not balance"), a child row's field
  (`lines.3.amount`), a field the form hides — is listed above the form on the create screen
  (`onServerErrorsPlaced` tells the page which errors the form placed).
- Field overrides come from `descriptor.fields` (`FieldOverride`): `label`, `hidden`, `options`,
  `relation`, or a custom `input`.

### Error messages and translation

Every validation sentence comes from one table, `src/lib/errorText.ts`, keyed by the service's
violation codes (`required`, `max_length`, `min_length`, `length`, `max`, `min`, `range`,
`positive`, `non_negative`, `pattern`, `email`, `url`, `values`, `reference_missing`,
`still_referenced`, `field_not_writable`, `unknown_field`, …) with the values the rule was checked
against (`{ max: 80 }`). Three sources feed it:

- the generated schema's checks, which carry the service code in the Zod issue's `params.code`;
- Zod's own checks (`.max()`, `.uuid()`, an enum, a missing value), mapped onto the same codes by
  `zodIssueCode`;
- the service's `violations` and its deserializer sentences (`src/lib/api/fieldErrors.ts`).

A code the table does not know keeps the message it arrived with. A database rule never shows its
identifier: "is already taken under the rule `account_code_taken`" reads "This value is already
used by another record".

To translate, replace the `PHRASES` and `TEXTS` objects in `src/lib/errorText.ts` (same keys, same
parameters); no other file holds error wording. A new service code gets its sentence by adding one
entry there.

### Inputs by kind

`renderField` (`src/crud/fieldRegistry.tsx`) maps `FieldKind` → an RHF-bound Mantine input from
`src/components/form/inputs.tsx`:

| Kind          | Component                                           |
| ------------- | --------------------------------------------------- |
| string / uuid | `RHFTextInput`                                      |
| text          | `RHFTextarea`                                       |
| number        | `RHFNumberInput`                                    |
| boolean       | `RHFSwitch`                                         |
| enum          | `RHFSelect` (from `enumValues`)                     |
| date          | `RHFDateInput` (ISO string)                         |
| relation      | `RHFAsyncSelect` — options via `useRelationOptions` |

(`RHFPasswordInput` also exists for password fields.) All bridge RHF ↔ Mantine with
`useController`, so the `Controller` boilerplate isn't repeated per field.

### Custom field input

Swap the input for one field without touching the engine:

```ts
// in a descriptor override (see custom-screens.md for where overrides live)
fields: [
  { field: "metadata", input: MetadataEditor }, // your component
];
```

Your component receives `{ control, name, label, meta, disabled, options, relation }`.

## Detail page

`src/crud/pages/RecordDetailPage.tsx` (body in `src/crud/RecordSurface.tsx`) shows:

- The record as a **read-only `CrudForm`** (all fields; server-side `@private` field security still
  applies).
- **Dates** in a history list read "9 days ago" (`RelativeTime`, `src/components/RelativeTime.tsx`): the exact
  date is the tooltip under a pointer and, on a touch screen, one tap away (a tap swaps the words for the date, the
  next swaps them back; a button with `aria-pressed`). Use it for any relative time you draw.
- **Delete** (delete-gated, confirm modal) and the resource's `actions` (service verbs).
- **Related collections** — child resources filtered by foreign key == this record's id, from
  the `related` config export (default: every collection the schema derives; see CLAUDE.md §4).
- A **context pane** beside the record (`context` / `contextSections` config exports).
- **Tabs the resource draws itself** (`recordTabs` config export): `{ id, label, permission?, component }`, drawn after
  History and before the collections, for something that hangs off the record but is not a resource of its own (a
  ledger the service keeps for it). The component gets `{ descriptor, row }` and reads what it needs; a tab is offered
  only to a caller who holds every `permission` it names. The tabs layout draws them; the `cards` layout does not.

> The older `descriptor.detail.tabs` hook is not read by the routed record screen.

## Routes

| Screen | Path                        |
| ------ | --------------------------- |
| List   | `/<space>/<app>/<resource>` |
| Create | `…/new`                     |
| Detail | `…/:id`                     |

Build paths with `paths` / `useGo()` from `src/paths.ts`.

## Form layout: stacked or label-left

A product chooses how its create and edit forms lay fields out, once at startup:

```ts
import { setFormLayout } from "@/crud/formLayout";
setFormLayout("label-left");
```

- `stacked` (default): one column, each label above its input and its hint under it, sections headed by a rule.
- `label-left`: each section (`fieldGroups`) is a card with its `title` and `description` in a header; each field is
  a row with the label on the left (300px: its name, a tag saying "Required" or "Optional", and its hint under them)
  and the input on the right. The tag follows the schema's required fields, so it says what the form enforces. The
  input keeps its own label for a screen reader, hidden from view. A form with no sections is one untitled card. A
  section none of whose fields is drawn hides. On a narrow screen the label sits above its input.

The tags' words are `form.tag.required` and `form.tag.optional` ("Wajib" and "Opsional" in Indonesian). The record
screen's in-place editing keeps its own label-and-value rows in either layout.

A label-left field can be drawn narrower than its column for a short value (a position, a code):
`fields: [{ field: "position", width: 160 }]`. A phone draws it full width.

### What surrounds the create form

`setFormChrome` from `@/crud/formLayout` adds, once at startup, what a product's design puts around the create form.
Every option is off by default:

```ts
import { setFormChrome } from "@/crud/formLayout";
setFormChrome({
  trail: true,
  saveAndAddAnother: true,
  plainSave: true,
  titleFromCreateLabel: true,
});
```

- `trail`: a square back button beside the title, and the way there above it ("Products › Categories").
- `saveAndAddAnother`: a "Save and add another" tick box at the left of the save bar (label-left forms); ticked, a
  saved record leaves a fresh form instead of opening the new record.
- `plainSave`: the submit reads "Save" rather than "Save {noun}".
- `titleFromCreateLabel`: the page is titled with the resource's `createLabel` ("Add Category") where it has one.

A resource gives the line under the create form's title with a `createSub` export (a message key or text). The
height of form fields is the `--bb-field-height` token (36px by default), and the save bar's buttons take
`--bb-action-height` and `--bb-action-size`, as a page heading's do.

### The record page as cards

`setRecordLook({ layout: "cards" })` from `@/crud/recordLook` lays every record page out as a design with read-only
detail cards draws it, instead of the default band, tabs and in-place sheet:

- a heading with a back button, the way there ("Products › Categories"), the record's name and the line under it, and
  its moves: the resource's own actions, a "⋯" menu (copy link, copy id, duplicate), Delete and Edit;
- each section (`fieldGroups`) in a card of its own, its fields as rows of a 200px label and the value, read only;
- beside them a "Summary" card: how many of each collection hang off the record, each count opening that
  collection's list narrowed to this record (where the collection has a list in the menu), when it was made and last
  changed and by whom, and a link to the first collection's list ("See 48 products"); the record's context
  (`context` sections) under it;
- "Edit" turns the cards' values into the same in-place inputs the sheet has, until "Done". A list's edit button
  opens the record that way (`?edit=1`).

The record's history and its collections have no tabs in this layout: the collections are reached from the summary.

### Completeness beside a long form

`CrudForm` tells a page its values as they stand with `onValuesChange` (once when it opens, then on every change).
`CompletenessRail` from `@/crud/CompletenessRail` draws, from `sectionProgress(descriptor, values, complete?,
initial?)`, how many of the sections with a required field are complete, a bar, and each section's state (Complete,
In progress, Required, Optional); clicking a section scrolls to its card. Pass the form's opening values as `initial`
on a new record, so defaults do not count as filled in; `complete` lets a section decide for itself (a list of rows).
