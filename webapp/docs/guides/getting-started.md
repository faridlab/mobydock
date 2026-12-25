# Getting started

**Goal:** clone → run → understand the layout → ship your first change.

## Prerequisites

- Node + **pnpm**.
- The **`metaphor`** CLI on your PATH (the workspace tool that runs codegen). It's part of the
  monorepo tooling — `metaphor doctor` from the workspace root checks your setup.
- A running backend (the Rust/Axum service) for live data — default dev URL `http://localhost:3000`.

## Install & run

```bash
pnpm install
cp .env.example .env        # then edit (see below)
pnpm schema:gen             # generate TS contracts into src/generated/
pnpm dev                    # http://localhost:5000
```

`.env` variables:

| Var                 | Purpose                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `VITE_APP_NAME`     | App display name (sidebar/login wordmark, title fallback). Default: `Backbone Admin`.             |
| `VITE_API_BASE_URL` | Backend base URL. Dev: `http://localhost:3000`. (Code default if unset: `http://localhost:8080`.) |
| `VITE_SENTRY_DSN`   | Sentry DSN — leave empty in dev.                                                                  |
| `VITE_APP_ENV`      | `development` / `production`.                                                                     |

## Commands

```bash
pnpm dev       # Vite dev server (port 5000)
pnpm schema:gen# regenerate contracts from the schema (metaphor schema generate:webapp backbone --output backbone-webapp)
pnpm test      # Vitest (incl. the generated-purity guard)
pnpm lint      # Biome (ignores src/generated)
pnpm format    # Biome auto-fix
pnpm build     # tsc --noEmit + vite build
pnpm check:csp # after a build: fails if the page would not load under `script-src 'self'` and a nonce style policy
pnpm check:bundle # after a build: the first load, the precache and the largest files; fails when a precached file is over the service worker's limit
```

## Serving it for many owners

One build can be served for many owners (a store platform, a white-label product). Two things make
that work without rebuilding:

- **Branding.** The host writes the owner's brand into the page it serves:
  `<meta name="app-brand" content='{"name":"…","logo":"…","icon":"…"}'>`. The admin reads it before
  sign-in (`src/lib/brand.ts`), so staff see their own name and the tab carries their title and icon;
  `rebrand()` updates it after the owner edits their profile. The sign-in screen shows `logo`; without one, the
  `icon` (or the name's initial) beside the name. Without the tag it carries `APP_NAME`.
- **A strict content-security policy.** The build emits no inline script, so a host can serve it under
  `script-src 'self'`, and no inline style, so with a per-response nonce it runs under `style-src 'self'
  'nonce-…'` too ([strict-style-policy](strict-style-policy.md)). `pnpm check:csp` keeps that true: run it after
  `pnpm build` (and in your release step), because an inline script appearing in `dist/index.html` is a blank page
  under that policy.
- **A bundle the service worker can precache.** The service worker precaches each file up to
  `maximumFileSizeToCacheInBytes` (4 MiB, `vite.config.ts`); a bigger file fails the build. Heavy libraries have
  their own vendor chunks (`vite.config.ts`), the app's own code the start page loads statically is one `start` chunk (so
  code moved to a lazy chunk does not add small shared files to the first load), and the rich-text and markdown editors load when a form first draws
  one (`src/components/form/lazyEditors.tsx`). A product's own screens should be lazy routes
  (`lazyRouteComponent` in the router). `pnpm check:bundle` after a build lists the largest files and flags any
  near the limit.

## Project tour

```
src/
├── main.tsx              # providers + transport injection (setHttpRequest)
├── router.tsx            # route tree + guards; imports "@/resources" (side-effect: register)
├── resources/index.ts    # AUTO-DISCOVERY: generated schemas → ResourceDescriptor[] → registry
├── generated/            # PURE TS from the schema (never hand-edit, except CUSTOM blocks)
│   ├── <module>/{domain,application,infrastructure}/   # one dir per schema module
│   └── shared/{crud,entity,http,types}/
├── crud/                 # the GENERIC engine (types, registry, introspect, columns, hooks, pages, form)
├── components/
│   ├── DataTable.tsx     # generic table
│   ├── datatable/        # filters (filter/), inline editors (celledit/), toolbar, row actions
│   ├── form/inputs.tsx   # RHF ↔ Mantine inputs
│   └── AppLayout.tsx     # sidebar shell
├── lib/                  # api/client.ts (transport + casing), csv, format, query, sentry
├── auth/                 # AuthProvider, rbac, tokenStore
└── features/             # ONLY custom screens: auth, home, not-found (NOT per-entity CRUD)
```

Full detail: [../ARCHITECTURE.md](../ARCHITECTURE.md).

## The mental model (read once)

1. The **schema** is the source of truth. `pnpm schema:gen` turns it into **pure TS** under
   `src/generated/` — Zod schemas + Clean-Architecture ports, no framework imports.
2. `src/resources/index.ts` **discovers** every generated entity (`import.meta.glob`) and builds a
   thin `ResourceDescriptor`. The router and the engine render from the registry — so a new entity
   appears automatically after regen.
3. You **customize** an entity by editing a few optional exports in its config folder
   `src/resources/<name>/index.ts` (columns, inline edit, relations, cell formatting, form sections —
   see [building-features](building-features.md)). You almost never create new files for a CRUD entity.

## Your first change (5 minutes)

Pick any entity, e.g. `product`. Open its config folder `src/resources/product/index.ts` and
adjust the list columns:

```ts
export const listSchema = schema.pick({
  name: true,
  price: true,
  is_active: true, // ← add a column
});
```

Save, open the Products list in the running app — `is_active` is now a default column. That's the
whole loop (config lives in `src/resources/<name>/`, a user-owned folder never touched by
`pnpm schema:gen`). Next: [building-features](building-features.md).
