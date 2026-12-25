# Documentation hub — Backbone Admin Webapp

Everything you need to understand and contribute to this webapp. If you read nothing else,
read [`getting-started`](guides/getting-started.md) then [`building-features`](guides/building-features.md).

## Reading paths

**New developer (zero → shipping a change)**

1. [getting-started](guides/getting-started.md) — set up, run, tour the code
2. [building-features](guides/building-features.md) — the core recipe (default columns, inline edit, relations)
3. [datatable](guides/datatable.md) — everything the list view does
4. [../CLAUDE.md](../CLAUDE.md) — the rules to follow

**Reviewer / maintainer**

1. [../CLAUDE.md](../CLAUDE.md) — what's allowed
2. [CONTRIBUTING.md](CONTRIBUTING.md) — workflow, conventions, commit style
3. [ARCHITECTURE.md](ARCHITECTURE.md) — the deep model

**AI agent joining the project**

1. [../CLAUDE.md](../CLAUDE.md) — hard rules (loaded every session)
2. [ARCHITECTURE.md](ARCHITECTURE.md) — how it's built
3. [reference/](reference/) — descriptor / field-kinds / hooks tables
4. [GLOSSARY.md](GLOSSARY.md) — shared vocabulary

## I want to… → read this

| Task                                                                   | Doc                                                                                                                                |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Define the default columns of a list                                   | [building-features](guides/building-features.md#1-default-list-columns) → [reference/field-kinds](reference/field-kinds.md)        |
| Make a cell editable inline                                            | [building-features](guides/building-features.md#2-inline-editable-cells)                                                           |
| Show a related record's name instead of a FK uuid                      | [building-features](guides/building-features.md#3-reference-relation-columns)                                                      |
| Format a list cell (currency / %, date, computed)                      | [building-features §4](guides/building-features.md#4-list-cell-formatting) → [reference/format-tokens](reference/format-tokens.md) |
| Group a form into sections / pick a specialized input                  | [grouped-form-fields](guides/grouped-form-fields.md) → [reference/input-tokens](reference/input-tokens.md)                         |
| Add a column filter / sort / search / date range                       | [datatable](guides/datatable.md)                                                                                                   |
| Give a list status tabs with counts, named filters, a sort, its views  | [reference/list-tabs-filters](reference/list-tabs-filters.md)                                                                      |
| Picture a list's records, fit its columns to the room, phone rows      | [reference/list-anatomy](reference/list-anatomy.md)                                                                                |
| Edit values in list cells, name which cells edit, write a cell editor  | [reference/cell-editors](reference/cell-editors.md)                                                                                |
| Edit many rows' typed cells in one table, with a quick fill            | [reference/bulk-edit-table](reference/bulk-edit-table.md)                                                                          |
| Add a custom cell renderer or whole screen                             | [custom-screens](guides/custom-screens.md)                                                                                         |
| Build a custom screen from the shared page, card and input parts       | [reference/shared-parts](reference/shared-parts.md)                                                                                |
| Say where a window of dates stands: live, scheduled, ended, off       | [reference/schedule-badge](reference/schedule-badge.md)                                                                            |
| Put a list of conversations beside the open one (an inbox)             | [reference/conversation-list](reference/conversation-list.md)                                                                      |
| Save a page of cards with one bar; settings sections; section index    | [reference/save-bar-and-settings](reference/save-bar-and-settings.md)                                                              |
| Extend the engine (new field kind / filter op / inline editor)         | [reference/engine-internals](reference/engine-internals.md)                                                                        |
| Give the engine the product's menu (apps, sections, unmounted screens) | [reference/menu-registry](reference/menu-registry.md)                                                                              |
| An app's overview: needs-you tiles, reports, quick actions, periods    | [reference/app-overview](reference/app-overview.md)                                                                                |
| A full report page: period with a comparison, figures, tables, export  | [reference/report-pages](reference/report-pages.md)                                                                                |
| Follow a feed of changes instead of polling lists on a timer           | [reference/event-feed](reference/event-feed.md)                                                                                    |
| Keep a field worker's moves while offline and send them later  | [reference/offline-queue](reference/offline-queue.md)                                                    |
| The team: members, invitations, accept page (`setPeople`)              | [reference/people](reference/people.md)                                                                                            |
| A current workspace, its switcher and per-workspace grants (`setWorkspaces`) | [reference/workspace-context](reference/workspace-context.md)                                                                |
| Fill the shell: product logo, workspace and person menus, live counts  | [reference/shell](reference/shell.md)                                                                                              |
| Pick another frame: a labelled sidebar with a header bar (`setLayout`) | [reference/shell §11](reference/shell.md#11-layout-presets-setlayout)                                                              |
| Hold a role to one screen, with no navigation (`setFocusedRoles`)      | [reference/shell §12](reference/shell.md#12-a-role-held-to-one-screen-setfocusedroles)                                             |
| Point the admin at a different backend (Backbone or salt)             | [reference/transport-adapters](reference/transport-adapters.md)                                                                    |
| Pick the language, add words, name a resource on every screen          | [reference/i18n](reference/i18n.md)                                                                                                |
| Light, dark or the device's own look; a product's brand file           | [reference/appearance](reference/appearance.md)                                                                                    |
| Serve the admin under a sub-path such as `/admin/`                     | [guides/serving-under-a-sub-path](guides/serving-under-a-sub-path.md)                                                              |
| Serve it under a strict style policy (a per-response nonce, nginx recipe) | [guides/strict-style-policy](guides/strict-style-policy.md)                                                                        |
| Build a create/edit form / detail page                                 | [forms-and-detail](guides/forms-and-detail.md)                                                                                     |
| Gate by permission / change the sidebar menu                           | [permissions-and-navigation](guides/permissions-and-navigation.md)                                                                 |
| Fetch data / understand snake_case↔camelCase                           | [data-and-transport](guides/data-and-transport.md)                                                                                 |
| Trash / restore / bulk edit                                            | [soft-delete-and-bulk](guides/soft-delete-and-bulk.md)                                                                             |
| Regenerate after a schema change                                       | [regenerating-from-schema](guides/regenerating-from-schema.md)                                                                     |
| Know the query-string syntax the backend accepts                       | [search.md](search.md)                                                                                                             |
| Know the REST endpoints each resource exposes                          | [crud-usecases.md](crud-usecases.md)                                                                                               |

## Document index

| Doc                                      | Purpose                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [../README.md](../README.md)             | Front door — what it is + quick start                                                                                 |
| [../CLAUDE.md](../CLAUDE.md)             | Behavior **rules** (lean, prescriptive)                                                                               |
| [ARCHITECTURE.md](ARCHITECTURE.md)       | **How** it's built (deep reference)                                                                                   |
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | **Why** — decision rationale                                                                                          |
| [CONTRIBUTING.md](CONTRIBUTING.md)       | Workflow, conventions, commit style                                                                                   |
| [GLOSSARY.md](GLOSSARY.md)               | Domain + technical terms                                                                                              |
| [FEATURES.md](FEATURES.md)               | Capability inventory — everything we've built                                                                         |
| [guides/](guides/)                       | Task-oriented how-tos (9 guides)                                                                                      |
| [reference/](reference/)                 | API tables: descriptor, field-kinds, hooks, input/format tokens, engine internals, shell, i18n, list tabs and filters |
| [search.md](search.md)                   | backbone-orm query syntax                                                                                             |
| [crud-usecases.md](crud-usecases.md)     | The 21 REST endpoints per resource                                                                                    |

## The big picture

```mermaid
flowchart TD
  S[Schema · Single Source of Truth · upstream] -->|pnpm schema:gen| G[src/generated/&lt;module&gt;<br/>pure TS: Zod + Clean-Arch ports]
  G -->|import.meta.glob| R[src/resources/index.ts<br/>builds ResourceDescriptor per entity]
  R --> REG[registry]
  REG --> RT[router.tsx<br/>/&lt;name&gt;, /&lt;name&gt;/:id, /&lt;name&gt;/new]
  REG --> ENG[Generic engine<br/>src/crud + src/components/datatable]
  ENG --> UI[List / Detail / Form screens]
  C[src/resources/&lt;name&gt;/index.ts<br/>listSchema · editSchema · includes · formats · fieldGroups] -.customizes.-> R
```

```mermaid
flowchart LR
  H[useResourceList / useResourcePatch<br/>src/crud/hooks.ts] --> P[generated repository / api client port]
  P --> GH[generatedHttp<br/>casing bridge: req snake→camel]
  GH --> KY[ky · injects JWT · refresh on 401]
  KY --> BE[(Rust/Axum backend)]
  BE --> GH2[generatedHttp<br/>resp data camel→snake]
  GH2 --> H
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full layout, the shallow casing bridge, and the
end-to-end flow.
