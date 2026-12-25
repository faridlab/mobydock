# Plan: Align backbone-webapp with schema-driven Clean Architecture + add a pure TS `contracts` generator target

> Status: **implemented** · Owner: backbone-webapp · Source of truth: `backbone-service/schema/models/*.model.yaml`

## Implementation outcome (what shipped — evolved from the plan below)

Mid-implementation the scope was widened (user direction) to **mobile parity**: generate the **full Clean Architecture** (domain + application + infrastructure) for **all modules**, not just pure domain contracts for the primary module.

- **Generator** (`metaphor-plugin-schema`): added the pure `contracts` target plus reworked `application`/`infrastructure` — **module-first** output `src/generated/<module>/{domain,application,infrastructure}` + `src/generated/shared/`; configurable `--import-alias` (`@/generated`); `--schema-dir`; gRPC made opt-in (`--with-grpc`, off by default — REST only); domain `service` is now a **pure port** (no `@tanstack`); REST API clients call an **injectable, fetch-compatible transport** (`shared/http`); shared `PaginatedResponse`; module-agnostic `metaphor.codegen.yaml`. Many latent generator bugs fixed (Metadata typing, factory defaults, numeric scalars, relation imports, enum/barrel collisions, PK detection for id-less entities, repo-impl ↔ port signatures). `cargo test` green; output idempotent + pure.
- **Modules generated**: the primary product module plus shared platform modules (identity/auth, file storage, …) — many entities, **0 TS errors**.
- **App wiring**: `pnpm schema:gen` (`scripts/schema-gen.sh`, loops every module via the golden-path `metaphor schema generate:webapp`); ky injected into the generated transport in `main.tsx` (reuses JWT/refresh); the reference feature refactored to **compose** the generated entity (entity + Zod + repository port); `openapi-typescript`/`api:types`/`types.gen.ts` removed; `src/vite-env.d.ts` added; Biome ignores `src/generated`.
- **Verification**: `tsc --noEmit` 0 errors · `vitest` green (incl. generated-purity guard) · `vite build` OK.
- **Workspace-aware command (consistency, no per-app script)**: `generate:webapp` now mirrors the kotlin/mobile generator — `--output <app-name>` resolves the app's `src/generated/` + the module set from `metaphor.yaml` (primary module + transitive `depends_on`/`external_imports`) and fans out. `pnpm schema:gen` is now the one-liner `metaphor schema generate:webapp backbone --output backbone-webapp` (the per-app shell script was removed). Default targets = `contracts,application,infrastructure`; default alias = `@/generated`. Modules generated for this app are the declared/reachable set; an undeclared module is excluded by the consistent command — declare it in `metaphor.yaml` (+ `metaphor sync`) to include it.

The original plan (pure-domain `contracts` only, primary module only) follows for reference.

---

## Context

`backbone-webapp` (Vite + React 19 + Mantine v7 + TanStack Query/Table/Router + RHF + Zod + ky) is part of a schema-driven monorepo where a single schema model (in `backbone-service/schema/models/*.model.yaml`) is the Single Source of Truth (SOT). The Rust service and the Kotlin `backbone-mobile` already **consume generated code** from that schema via `metaphor-plugin-schema`. The webapp currently **does not** — its domain types are hand-written (e.g. a hand-authored subset of the schema's entity in its model file), and its types pipeline uses `openapi-typescript` (a stub `src/lib/api/types.gen.ts`).

**Verified ecosystem facts driving this plan:**

- The TS/webapp generator **already exists and works** in `metaphor-plugin-schema` (`generate:webapp`, 14 targets). It is fully implemented, never yet run against this product.
- Its **pure targets already match this app's needs**: `schemas` (Zod, imports only `zod`), domain `entity` (plain `interface`, local imports only), `enums` (zero imports), `repository` (pure port interfaces). These = the "genotype" this app's `CLAUDE.md` mandates.
- Its **other targets violate this app's rules**: `domain_service` emits `@tanstack/react-query` hooks (framework coupling); `forms`/`pages`/`presentation` emit **MUI v6** (this app is **Mantine v7**). The app `CLAUDE.md` explicitly forbids "a generator that emits TS code coupled to a framework."
- The generator writes plain `.ts` into a `domain/` tree using `@webapp/*` aliases and writes **no codegen manifest / no `.gen.ts` marking** — a gap vs this app's `src/generated/` + `*.gen.ts` convention.

**User decisions (this session):**

1. **Add a slim, pure `contracts` target** to `metaphor-plugin-schema` (genotype only: entities, Zod, enums, repository ports, DTOs — no React/Mantine/TanStack).
2. **Generator emits TS types directly** → drop `openapi-typescript` / `pnpm api:types` / `types.gen.ts`.
3. Generated code lives **in-repo at `backbone-webapp/src/generated/`** (consumed via `@/generated`).
4. **Full wiring now**: build the target, wire the app, refactor existing features to consume generated contracts.

**Intended outcome:** one generation path from the schema SOT producing pure, framework-free TS contracts that the webapp composes idiomatically (Mantine + TanStack phenotype hand-written), bringing the app into compliance with Clean Architecture / DDD / SOLID as defined in its `CLAUDE.md`.

---

## Review findings (compliance baseline)

The app is already reasonably clean (feature-folder layering, ky hidden behind `lib/api`, centralized query-key factory, Zod-as-validation, RBAC/auth context, themed Mantine). Gaps vs the strategy:

- **G1 — Not schema-driven.** Domain types/validation are hand-written and duplicate the SOT (a hand-written `features/<entity>/schema.ts` ↔ the entity's model file). Drift risk; violates "Schema = SOT".
- **G2 — Two type sources.** `openapi-typescript` stub coexists with hand-written Zod. `CLAUDE.md §6` requires picking one → generator (decision #2).
- **G3 — No codegen contract.** No `metaphor.codegen.yaml`, no `*.gen.ts` marking, no `user_owned` globs → regen safety undefined.
- **G4 — Naming drift.** A hand-written feature used its own camelCase field names; the schema uses snake_case (`name`, `price`, `category_id`). Generated genotype follows the schema; any display-only renaming stays in the **phenotype** (UI labels/columns) only.
- **G5 — No tests.** Vitest configured, zero tests. Add contract-consumption + form-validation tests.

---

## Part A — Add the `contracts` target to `metaphor-plugin-schema`

Goal: a new opt-in target that emits ONLY pure genotype as `*.gen.ts`, reusing the existing pure generators; framework-free; with a manifest. Located in `metaphor-plugin-schema`.

1. **Register the target** — `src/webgen/config.rs`:
   - Add `Contracts` to `enum Target`.
   - `Target::parse`: accept `"contracts"` / `"pure"`.
   - Keep it **out of** `from_targets("all")` (opt-in, so it never collides with the MUI/TanStack targets).
   - Add a config knob for the import alias (default `@/generated/{module}`) and a `gen_suffix` (default `.gen`) to `struct Config`. Surface via the existing CLI flags in `src/commands/webapp.rs` / `src/commands/mod.rs` (`GenerateWebapp`), e.g. `--import-alias`.

2. **New generator module** — `src/webgen/generators/contracts/mod.rs` (`ContractsGenerator`). Reuse the already-pure building blocks rather than re-implementing:
   - **Entities** → reuse logic in `src/webgen/generators/domain/entity.rs` (plain `interface` + guards/factories).
   - **Zod schemas + inferred DTOs** → reuse `src/webgen/generators/domain/entity_schema.rs` (`create/update/patch` schemas + `z.infer` types = the DTOs).
   - **Enums** → reuse the enum emitter in `entity.rs`.
   - **Repository ports** → reuse `src/webgen/generators/domain/repository.rs` (pure interface + `Paginated<Entity>Response`). These are the DIP "ports" the app `CLAUDE.md` explicitly endorses as genotype.
   - **EXCLUDE** `domain_service.rs` (TanStack hooks), `presentation/*`, `application/*`, `infrastructure/*`.
   - Emit files with the **`.gen.ts`** suffix; use **relative imports within the generated module** (avoid `@webapp/*` coupling); emit a barrel `index.gen.ts` per module.
   - Write a **`metaphor.codegen.yaml`** at the output root listing the generated tree as generator-owned and reserving `user_owned:` globs (so the app's hand-written composition files are never touched).
   - Reuse `TypeMapper` (`src/webgen/generators/domain/type_mapping.rs`) unchanged for type/Zod mapping.

3. **Dispatch** — `src/webgen/generator/base.rs` (and/or `enhanced.rs`): add the `Target::Contracts => ContractsGenerator::new(config).generate(...)` arm.

4. **Docs** — extend `docs/generate-webapp.md` with the `contracts` target, its purity guarantees, and the `--import-alias` flag.

Resulting command:

```bash
metaphor schema generate:webapp backbone \
  --target contracts \
  --output backbone-webapp \
  --import-alias @/generated
```

---

## Part B — Wire the admin webapp to consume generated contracts

Located in the `backbone-webapp` project root.

1. **Path alias** — `tsconfig.json` + `vite.config.ts`: add `@/generated/*` → `src/generated/*` (alongside existing `@/*`). Add `src/generated/` to Biome ignore so generated files aren't linted/formatted.

2. **Generate the contracts** for the primary module into `src/generated/` (entities, Zod, enums, repository ports, DTOs for `Product` and the other domain entities the admin uses).

3. **Refactor the reference feature to compose, not duplicate** (the canonical pattern to copy for every other feature):
   - `features/<entity>/schema.ts` → re-export the generated `Product` entity + Zod from `@/generated/backbone`, adding only UI-only `.extend()` refinements. Delete the hand-written field list (genotype now comes from schema).
   - `features/<entity>/api.ts` → keep TanStack Query hooks (phenotype), but type them against the generated entity/DTO and the generated repository **port** (compose Query on top of the port; do **not** generate or hand-write a heavy repository — per `CLAUDE.md §5/§9`).
   - `features/<entity>/columns.tsx` + the form → bind to **generated field names** (`name`, `price`, `is_active`, …) while keeping any **display-only labels** (phenotype freedom; resolves G4).
   - The page component unchanged structurally.

4. **Remove the second type source (G2):**
   - Delete `src/lib/api/types.gen.ts` and the `pnpm api:types` script; remove `openapi-typescript` from `package.json`.
   - Add `pnpm schema:gen` → the `generate:webapp … --target contracts` command above.
   - Update `README.md` setup steps (`pnpm schema:gen` replaces `pnpm api:types`) and `CLAUDE.md §6` to mark both open decisions **resolved** (types via generator; `src/generated/` boundary).

5. **Codegen contract (G3):** commit the generator-written `backbone-webapp/metaphor.codegen.yaml`; ensure `user_owned:` covers all hand-written trees (`src/features/**`, `src/components/**`, `src/auth/**`, `src/lib/**` except generated, `src/router.tsx`, `src/theme.ts`).

6. **Roll out to the other features** (full-wiring scope): scaffold the remaining admin features (e.g. `Category`, and other entities) using the refactored reference feature as the template — each = generated genotype + hand-written Mantine/TanStack phenotype.

---

## Part C — Tests (G5)

- Add Vitest tests proving generated Zod validates correctly and that feature schemas compose the generated ones (e.g. `features/<entity>/schema.test.ts`).
- Add a guard test asserting no file under `src/generated/**` imports `react`, `@mantine/*`, `@tanstack/*`, or `ky` (enforces the purity contract).
- Add a form-validation test for the reference form against the generated schema.

---

## Critical files

**Generator (`metaphor-plugin-schema`):**

- `src/webgen/config.rs` — add `Contracts` target + config knobs.
- `src/webgen/generators/contracts/mod.rs` — NEW slim generator (reuses domain/entity.rs, entity_schema.rs, repository.rs, type_mapping.rs).
- `src/webgen/generator/base.rs` — dispatch arm.
- `src/commands/webapp.rs`, `src/commands/mod.rs` — `--import-alias` flag.
- `docs/generate-webapp.md` — document the target.

**Admin webapp:**

- `tsconfig.json`, `vite.config.ts`, `biome.json` — alias + ignore.
- `src/generated/**` — NEW generated output (+ `metaphor.codegen.yaml`).
- `src/features/<entity>/{schema.ts,api.ts,columns.tsx,form}` — compose generated contracts (template for all features).
- `package.json` — drop `openapi-typescript`/`api:types`, add `schema:gen`.
- `README.md`, `CLAUDE.md` — update; mark §6 decisions resolved.

---

## Verification

1. **Generator builds & runs:** `cargo build` in `metaphor-plugin-schema`; then `metaphor schema generate:webapp backbone --target contracts --output backbone-webapp --dry-run` lists expected files; run without `--dry-run`.
2. **Purity:** grep `src/generated/**` for `react|@mantine|@tanstack|ky` → zero hits (also covered by the guard test).
3. **Idempotency:** run `schema:gen` twice → no diff.
4. **App compiles:** `pnpm install && pnpm build` (tsc + vite) passes with generated imports.
5. **App runs:** `pnpm dev`, open the reference resource, confirm list + create/edit form validate against the generated schema.
6. **Tests:** `pnpm test` green, including the purity guard and schema-composition tests.
7. **Regen safety:** edit a hand-written feature file, re-run `schema:gen`, confirm the edit survives (covered by `metaphor.codegen.yaml` `user_owned`).
