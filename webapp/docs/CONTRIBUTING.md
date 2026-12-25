# Contributing

How we work in this repo. Read [`../CLAUDE.md`](../CLAUDE.md) first (the hard rules); this
covers the day-to-day workflow and conventions.

## Workflow

1. Branch off `main` (don't commit straight to `main`).
2. Make the change. Most feature work is **editing a resource's config folder**
   (`src/resources/<name>/index.ts`), not writing new files — see
   [guides/building-features.md](guides/building-features.md).
3. Before pushing, run the gates:

   ```bash
   pnpm lint     # Biome (ignores src/generated)
   pnpm test     # Vitest, incl. the generated-purity guard
   pnpm build    # tsc --noEmit + vite build
   ```
4. Open a PR. Keep it focused; describe _why_, not just _what_.

## Commit convention

- **Group commits by functionality.** Small related files go together; a large/standalone file
  gets its own commit. Don't dump unrelated changes into one commit.
- **One-line message explaining _why_** the change was made — not a restatement of the diff.
  Avoid filler ("update code", "fix stuff"). Good: `read camelCase tokens from login so the
  session actually persists`.
- **No co-author or signature lines.**

Example sequence for a multi-part change:

```
extract relation option fetching into a shared hook so form/filter/inline editors share one source
add opt-in inline cell editing so list rows can be edited in place via a single-field PATCH
mark provider_service name/price cells editable to exercise inline editing end to end
```

## Code conventions

- **snake_case in the webapp.** Zod schemas, columns, form fields, and PATCH bodies are
  snake_case; the transport bridges to the API's camelCase (see
  [guides/data-and-transport.md](guides/data-and-transport.md)). The exception is a **relation
  `label`**, which is camelCase (`displayName`) because hydrated `?include=` objects skip the
  bridge.
- **Small, single-purpose files.** When a file grows into many independent cases, split per case
  behind a shared props type — the pattern used by `src/components/datatable/filter/` (one file
  per filter kind) and `src/components/datatable/celledit/` (one file per inline editor). The
  parent keeps only the `switch`.
- **Reuse before adding.** Check for an existing hook/util/component first (e.g.
  `useRelationOptions`, `coerce`, `defaultCell`, `Gate`). Don't reinvent.
- **Biome** owns formatting (2-space, 100 cols, double quotes). Run `pnpm format`; don't fight it.
- **TanStack Query is the data layer.** Compose hooks over the generated ports; never add a
  hand-written repository/use-case wrapper (the generated `application/` layer exists for parity
  and the webapp deliberately bypasses it).

## Hard rules (see CLAUDE.md for the full list)

- **Never hand-edit `src/generated/*`** except inside a `// <<< CUSTOM … // END CUSTOM` block of
  a `*.schema.ts`. Everything else is overwritten by `pnpm schema:gen`. To change generated logic,
  change the **schema**.
- **Never edit `modules/*`** (upstream clones) — fix upstream and re-sync.
- **Don't create a `features/<entity>/` folder for a CRUD entity.** The engine already renders it;
  customize via its `src/resources/<name>/` config ([custom-screens](guides/custom-screens.md)). `features/`
  is only for genuinely custom screens (`auth`, `not-found`).

## Testing

Vitest + Testing Library (jsdom). What's covered today:

| Test                                             | Guards                                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `src/__tests__/generated-purity.test.ts`         | generated code imports no framework                                             |
| `src/__tests__/notfound_render.test.tsx`         | routing + standalone 404                                                        |
| `src/crud/introspect.test.ts`                    | Zod → FieldKind classification                                                  |
| `src/crud/coerce.test.ts`                        | value coercion before PATCH                                                     |
| `src/menu/menu.test.ts`                          | the menu registry: lookups, first-app-owns-key, unmounted, derived default      |
| `src/__tests__/nav-classification.test.ts`       | which entities live inside a parent (`src/crud/entityRoles.data.ts`)            |
| `src/__tests__/app-boundaries.test.ts`           | Staff-only code (`store.ts`, `data/fixtures/`) is not reached from the Self app |
| `src/components/datatable/EditableCell.test.tsx` | inline edit commit/cancel                                                       |

When adding engine logic (a hook, a classifier rule, an editor), add a focused unit test next to
it. UI plumbing that just wires Mantine props doesn't need a test; behavior (commit, coerce,
classify, route) does. Mock hooks with `vi.hoisted()` + `vi.mock()` (see the EditableCell test).
Remember Mantine needs a `window.matchMedia` polyfill in jsdom render tests.
