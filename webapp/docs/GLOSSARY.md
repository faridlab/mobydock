# Glossary

Shared vocabulary. Use these terms consistently in code and docs.

## Domain terms

These come from the **schema** and are identical across the Rust backend, the KMP mobile app,
and this webapp (the "ubiquitous language"). The skeleton ships with no fixed domain — your
schema defines the entities. The terms below are **illustrative examples** of the kind of
entities the engine renders.

| Term                   | Meaning                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Entity / Resource**  | Any backend type the schema defines; the engine renders each as CRUD screens.                                   |
| **Product** (example)  | A neutral example entity (fields such as `name`, `price`, `is_active`, `category_id`).                          |
| **Category** (example) | An example reference entity a `Product` points to via `category_id`.                                            |
| **Module**             | A generated bounded context (e.g. a `backbone` product module, an identity/auth module, a file-storage module). |

## Technical terms

| Term                                  | Meaning                                                                                                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **SOT**                               | Single Source of Truth — the upstream schema. All types/validation/contracts derive from it.                                                                                                                                         |
| **Genotype → phenotype**              | The schema (genotype) is identical across targets; each runtime expresses it differently (phenotype). Generated domain/validation = genotype; React/Mantine UI = phenotype.                                                          |
| **Generated code**                    | `src/generated/**` — pure TS (Zod only) emitted by `pnpm schema:gen`. Never hand-edited.                                                                                                                                             |
| **Resource config folder**            | `src/resources/<name>/index.ts` — user-owned home of the five Tier-1 knobs (`listSchema`, `editSchema`, `includes`, `formats`, `fieldGroups`). Folder name = the resource key. See [building-features](guides/building-features.md). |
| **CUSTOM block**                      | The `// <<< CUSTOM … // END CUSTOM` region of a `*.schema.ts` — the legacy home of the Tier-1 knobs, still read as a fallback. New config goes in the resource config folder.                                                        |
| **Descriptor** (`ResourceDescriptor`) | The thin per-entity config the engine renders from. Auto-built in `src/resources/index.ts`. See [reference/resource-descriptor.md](reference/resource-descriptor.md).                                                                |
| **Registry**                          | The in-memory map of descriptors (`src/crud/registry.ts`).                                                                                                                                                                           |
| **Port**                              | A generated interface the webapp depends on: the **repository** (data ops) and the **service** (batch + soft-delete ops, = the api client).                                                                                          |
| **Casing bridge**                     | The transport-layer snake_case↔camelCase conversion in `src/lib/api/client.ts`. **Shallow** (top-level keys only).                                                                                                                   |
| **FieldKind**                         | A field's classified type (`string`, `text`, `number`, `boolean`, `enum`, `date`, `uuid`, `relation`, `json`). Drives presenter/form/filter/inline-editor. See [reference/field-kinds.md](reference/field-kinds.md).                 |
| **`listFields`**                      | Default-visible list columns, from `listSchema`.                                                                                                                                                                                     |
| **`editableFields`**                  | Inline-editable cells, from `editSchema`.                                                                                                                                                                                            |
| **`includes`**                        | Reference (FK) relations to expand + show as labels, from `includes`.                                                                                                                                                                |
| **`formats`**                         | List-cell display formatting (token or `(value,row)` fn), from the `formats` config. A non-field key = a virtual computed column. See [reference/format-tokens](reference/format-tokens.md).                                         |
| **`groups` / field groups**           | Form `<Fieldset>` sections, from the `fieldGroups` config. See [guides/grouped-form-fields](guides/grouped-form-fields.md).                                                                                                          |
| **Format token**                      | A string naming a list-cell formatter (`currency`, `percent`, `datetime`, …) resolved by `formatTokens.tsx`.                                                                                                                         |
| **Input token**                       | A string naming a specialized form input (`currency`, `nik`, `dateRange`, …) resolved by `inputTokens.tsx`.                                                                                                                          |
| **Virtual column**                    | A display-only list column derived from the row via a `formats` key that is not a schema field (no sort/filter).                                                                                                                     |
| **Projection (`?fields=`)**           | Limiting which columns the API returns. The engine projects to `listFields` + id + include names + editableFields.                                                                                                                   |
| **Include (`?include=`)**             | Expanding a FK into the nested related object (hydration).                                                                                                                                                                           |
| **Presenter**                         | The read-only cell renderer (`defaultCell`).                                                                                                                                                                                         |
| **Soft delete / trash**               | Records are flagged deleted, not removed; restorable. Needs a generated `service`.                                                                                                                                                   |
| **Inline editing**                    | MUI-style: single-click a cell → per-kind editor → single-field PATCH.                                                                                                                                                               |
| **PUT vs PATCH**                      | Full edit form → PUT (`repository.update`, all fields). Inline edit → PATCH (`service.patch`, one field).                                                                                                                            |
