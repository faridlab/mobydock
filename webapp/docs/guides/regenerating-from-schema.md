# Regenerating from the schema

**Goal:** safely regenerate the TS contracts and know what survives.

## The command

```bash
pnpm schema:gen
# = metaphor schema generate:webapp backbone --output backbone-webapp
```

Idempotent — output depends only on the schema. Run it after any schema change, or after pulling
changes that touch the schema. Output lands in `src/generated/<module>/{domain,application,
infrastructure}` + `src/generated/shared/`.

## What's owned by whom

`src/generated/metaphor.codegen.yaml`:

```yaml
generated: # OVERWRITTEN every regen — never hand-edit
  - "*/domain/**"
  - "*/application/**"
  - "*/infrastructure/**"
  - shared/**
user_owned: # the generator NEVER touches these
  - features/**
  - components/**
  - auth/**
  - lib/**
  - hooks/**
```

Your **per-entity config lives outside the generated tree** — in `src/resources/<name>/index.ts`
(`listSchema` / `editSchema` / `includes` / `formats` / `fieldGroups`, see
[building-features](building-features.md)) — so regen can't touch it. Anything you put **inside** a
generated file (other than the legacy `// <<< CUSTOM … // END CUSTOM` block, still preserved for
backward compatibility) is wiped.

## Guards that keep generated code honest

- **Purity** — `src/__tests__/generated-purity.test.ts` scans `src/generated/**` and fails if any
  file imports a framework. Forbidden: `react`, `react-dom`, `@mantine/`, `@tanstack/`, `ky`,
  `@hookform/`, `react-hook-form`, `react-router`, `nice-grpc`, `@sentry/`. Allowed: `zod`, relative
  paths, `@/generated/…`.
- **Lint** — `biome.json` ignores `src/generated/**` (generated code isn't hand-styled).

## What a schema change does to your customizations

Because `src/resources/<name>/index.ts` imports the regenerated entity schema and its
`listSchema`/`editSchema` are `schema.pick({...})`, a renamed or removed field becomes a
**TypeScript compile error** in the `.pick()` — `pnpm build` catches it. That's the safety net:
rename `cost` → `price` in the schema, regen, and any `.pick()` still naming `cost` fails to
compile until you fix it. `includes` are plain objects, so verify those by eye (the `includes`
guard test also catches a bad `fk`/`resource`/`label`).

## Troubleshooting

| Symptom                                     | Likely cause                                                                                                          |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| New entity doesn't appear in the app        | No repository factory generated, or `pnpm dev` not restarted (the registry is built from `import.meta.glob` at load). |
| A column you set in `listSchema` is blank   | The field name doesn't match the schema (typo), or it's a relation/json kind (use `includes` / leave it out).         |
| An include column shows a uuid, not a label | `label` is wrong or snake_case — it must be the **camelCase** key on the hydrated object (`displayName`).             |
| `pnpm build` fails after regen              | A `src/resources/<name>/` `.pick()` references a renamed/removed field — update it.                                   |
| Purity test fails                           | A framework import leaked into a generated file — fix the **generator** upstream, not the file.                       |

## Refreshing only the shared runtime (the skeleton itself)

This repo keeps `src/generated/shared/` and nothing else generated, so there is no module for
`pnpm schema:gen` to regenerate. The shared runtime does not depend on a module: generate any one
into a scratch folder and take only its `shared/` tree.

```bash
# from the metaphora workspace root; any module with a schema works
metaphor schema generate:webapp backbone_sapiens \\
  --schema-dir modules/backbone-sapiens/schema --output /tmp/webapp-gen
rm -rf src/generated/shared && cp -R /tmp/webapp-gen/shared src/generated/shared
git diff --stat src/generated     # review, then run lint, test and build
```

Leave `src/generated/metaphor.codegen.yaml` as it is: its `user_owned` list is this repo's own.
Record the generator version in the commit message. Consuming apps get the same files from their own
`schema:gen`, so the shared tree here and in a product built with the same generator are identical.

## Never

- Edit a generated file outside its CUSTOM block.
- Edit `modules/*` (upstream clones) — fix upstream and re-sync.
- Add a hand-written file under a generator-owned tree and expect it to survive.
