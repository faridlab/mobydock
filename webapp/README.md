# Backbone Admin Webapp

A **generic, schema-driven admin skeleton**. One generic engine renders every backend
entity as a full list / detail / form CRUD screen — so there is **no per-entity
hand-written code**. Add a column, an inline-editable cell, or a relation by editing a few
lines in the entity's generated schema file; the UI updates itself.

## Quick start

```bash
pnpm install
cp .env.example .env        # set VITE_API_BASE_URL (dev backend default: http://localhost:3000)
pnpm schema:gen             # generate TS contracts from the schema (src/generated/)
pnpm dev                    # http://localhost:5000
```

Other commands: `pnpm test` (Vitest), `pnpm lint` / `pnpm format` (Biome),
`pnpm build` (`tsc --noEmit` + Vite build).

## 30-second mental model

```
schema (Single Source of Truth, upstream)
   │  pnpm schema:gen
   ▼
src/generated/<module>/…      pure TypeScript: Zod schemas + Clean-Architecture ports
   │  import.meta.glob  (src/resources/index.ts)
   ▼
ResourceDescriptor[] → registry → generic routes + list/detail/form (src/crud, src/components/datatable)
```

- The **schema** is the source of truth; a generator emits **pure, framework-free TS** under
  `src/generated/` (Zod only — no React/Mantine/ky).
- `src/resources/index.ts` **auto-discovers** every generated entity and builds a thin
  descriptor. New entity in the schema → it shows up in the app after `pnpm schema:gen`.
- You **customize** an entity by authoring a few small exports in its user-owned config folder
  `src/resources/<name>/index.ts` (list columns, inline edit, relations, cell formatting, form
  sections) — never by scaffolding a per-entity feature/data layer.

> Don't recognize this layout? Earlier docs described a `features/<entity>/` copy-paste
> pattern — that no longer exists. The current model is the generic engine above.

## Documentation

Start at the **[documentation hub → `docs/README.md`](docs/README.md)**. Highlights:

| You want to…                                                        | Read                                                                  |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Get set up and tour the code                                        | [docs/guides/getting-started.md](docs/guides/getting-started.md)      |
| Build/customize a feature (default columns, inline edit, relations) | [docs/guides/building-features.md](docs/guides/building-features.md)  |
| Understand how it all fits together                                 | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)                          |
| Follow the rules / conventions                                      | [CLAUDE.md](CLAUDE.md) · [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) |
| See every capability we've built                                    | [docs/FEATURES.md](docs/FEATURES.md)                                  |

## Stack

Vite · React 19 · TypeScript · Mantine v9 · TanStack Query / Table / Router · React Hook
Form + Zod · Zustand · ky · Biome · Sentry. Domain contracts are **generated from the schema**
(no `openapi-typescript`). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full picture.
