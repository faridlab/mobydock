# PROJECT_CONTEXT.md — Backbone Admin Webapp

This document records the **narrative and rationale** behind this project's
architecture decisions. A companion to `CLAUDE.md` — not a replacement.

- `CLAUDE.md` = behavior rules (WHAT is allowed/not). Lean, prescriptive.
- `PROJECT_CONTEXT.md` (this file) = background & rationale (WHY we're here).

Read this file to understand the context; follow `CLAUDE.md` for execution.

> **Status (superseded in places).** This is a historical record of the original
> decisions. Two scaffold-era specifics no longer hold: the `features/<entity>/`
> copy-paste CRUD template was replaced by the **generic auto-derived engine**
> (`src/crud` + `src/resources/index.ts`), and `openapi-typescript` was **dropped**
> (the schema generator emits TS directly). For the current architecture and how to
> build features, see [`ARCHITECTURE.md`](ARCHITECTURE.md) and
> [`guides/building-features.md`](guides/building-features.md). The _why_ below is
> still accurate.

---

## 1. What this is

A **generic, schema-driven admin skeleton** — a reusable web app that renders any
backend entity as CRUD screens. It is **CRUD-heavy** by design: many data-management
resources flow through one engine. The backend is a Rust/Axum service that exposes
an OpenAPI spec.

This project is part of a **schema-driven, monorepo-like ecosystem** (see §5) —
which shapes nearly every non-trivial architecture decision here.

---

## 2. Decision context: why this stack

The decision order and reasoning, so nobody reopens a settled debate.

### Build tool: Vite (NOT Create React App)

CRA was **officially deprecated** (sunset Feb 2025). CRA gets no new features or
security updates and has friction with React 19. Vite is the de facto standard:
fast dev server (esbuild/Rollup), simple config. No further debate here.

> Note re the "init tool like create-next-app" question: `create-vite`
> (`npm create vite@latest -- --template react-ts`) EXISTS, but its template is
> minimal (no ESLint/Prettier/test/hooks). For this project we do NOT start from
> there — the scaffold already built is complete with the stack below. A
> long-term reproducible init will likely become part of the ecosystem generator
> (§5), not an external tool. Avoid unproven third-party scaffolders (e.g.
> "ScaffoldX") — same risk pattern as CRA.

### Architecture: Path A (composable) — NOT a ready-made admin framework

Two options were considered:

- **Path A — composable**: assemble from focused libraries (TanStack, RHF, etc).
  Full control, no lock-in.
- **Path B — ready-made admin framework** (Refine / React Admin): instant CRUD
  scaffolding, but binds you to the framework's abstractions & conventions.

**Path A was chosen.** Reason: this skeleton is meant for products with a long
lifespan (not a throwaway internal tool). Admin-framework lock-in hurts precisely
when the product is large and needs customization outside their conventions. The
engineer is also comfortable holding control. (Path B is valid for chasing PMF
very fast — but that's not the trade-off chosen here.)

### UI library: Mantine — the shadcn → MUI → Mantine journey

This moved twice; the final rationale matters so it doesn't wobble again:

1. **shadcn/ui** — initial candidate. Flexible, you own the code (Tailwind). Good
   for a distinct visual identity.
2. **MUI** — seriously considered. The most mature admin components. BUT two
   frictions emerged: (a) default styling uses **Emotion** (runtime CSS-in-JS,
   has overhead); its zero-runtime path (Pigment CSS) is still alpha/opt-in.
   (b) the powerful **MUI X DataGrid** is partly paid (Pro/Premium) — tension
   with the Path A philosophy (no lock-in, no hidden costs).
3. **Mantine — LOCKED.** Why Mantine resolves the MUI frictions:
   - **Zero-runtime is already native**: the v7 rewrite (2023) dropped Emotion →
     CSS Modules. The advantage that is still alpha in MUI has been mature in
     Mantine for years.
   - **Mantine's weakness is irrelevant for us**: its main criticism is the lack
     of a premium data grid on par with MUI X. But we use **TanStack Table
     headless** (see below), so that "weakness" has zero impact — and we also
     escape the DataGrid licensing drama.
   - Bonus: `@mantine/hooks` (100+ hooks) is valuable on its own.
   - Accepted trade-off: a smaller community than MUI (fewer StackOverflow
     answers). Judged minor because Mantine's official docs are excellent.

   **Discipline note:** this was the third UI candidate. Decision: lock Mantine,
   don't look at other libraries until there are 3-4 CRUD modules done.

### Table: TanStack Table (headless) + rendered via Mantine

A headless table library = table logic (sorting, filtering, pagination, row
model) SEPARATE from presentation. The bridge to Mantine is `flexRender` +
Mantine's `Table` components. Result: free & powerful table logic (including
server-side pagination to the Rust backend), consistent Mantine Material look, no
paid license, no lock-in. Wrapped once into a generic `DataTable` → reused by all
modules.

### The rest (UI-agnostic, unaffected by the UI choice)

- **Server state**: TanStack Query — the heart of a CRUD app. Caching, mutation,
  optimistic update, auto-invalidation. This is what removes fetch boilerplate.
- **Form**: React Hook Form + Zod (via `Controller`, since Mantine inputs are
  controlled). Zod = type-safe validation whose schema is reusable.
- **Routing**: TanStack Router — type-safe, typed search params (important: admin
  filter/pagination state should live in the URL). Chosen over React Router 7 for
  TanStack ecosystem coherence.
- **Client state**: Zustand (global UI state when needed — sidebar, etc).
- **HTTP**: ky + interceptor (JWT inject, refresh token, normalized errors).
- **API types**: ~~openapi-typescript~~ → **dropped**; the schema generator emits TS
  contracts directly (`src/generated/`). One generation path, no parallel source.

---

## 3. Agreed requirement tiers (all taken)

When designing the skeleton, requirements were mapped to 3 tiers. **All taken.**

- **Tier 1 (blocking — decided up front):** Auth + backend-driven RBAC (login,
  refresh token, route guard; roles/permissions come from the backend profile);
  routing (TanStack Router); API contract source (OpenAPI — backend ALREADY exposes
  it); centralized currency & date formatting (locale/currency are configurable
  via `VITE_LOCALE` / `VITE_CURRENCY`, see `src/lib/format.ts`).
- **Tier 2 (free from Mantine):** `@mantine/notifications`, `modals`, `dates`,
  `dropzone`, `charts`. Already wired.
- **Tier 3 (production hygiene):** TanStack Query cache strategy (query-key
  factory), Sentry, Biome (lint/format), Vitest, per-environment env,
  skeleton/empty states.

---

## 4. Confirmed technical decisions

- The Rust backend **already exposes an OpenAPI spec**.
- Routing: **TanStack Router** (locked).
- Token: access token in-memory; refresh token an httpOnly cookie the service sets.
  The backend remains the RBAC authority; frontend RBAC is for UX only.

---

## 5. Schema-driven ecosystem context (MOST decisive)

This is what sets the project apart from an ordinary React webapp, and why
applying Clean Architecture/DDD/SOLID here is in fact appropriate (not
over-engineering).

**Topology:** there is **one schema model as the Single Source of Truth (SOT)**.
From the schema, a generator produces artifacts for multiple targets: Rust
(the backend service), Kotlin (mobile KMP), and **TypeScript (this webapp)**. All of
them support Clean Architecture/DDD/SOLID/Clean Code consistently across targets.

**Confirmed topology decisions:**

- **Schema = SOT (single apex).**
- **OpenAPI is DERIVED from the schema** — not a parallel source. This closes the
  "two TS type pipelines" gap that could cause drift.
- **The generator produces PURE TypeScript** (framework-free): models, value
  objects, validation (Zod), DTOs, error taxonomy, ports/contracts. At the point
  it needs to **import / extend from the webapp core**, that's where the webapp
  composes.

**Why architectural consistency here = an asset, not ceremony:**
There was an initial concern about over-engineering (applying full Clean
Arch/DDD on the frontend = the "add 1 field, touch 5 files" maintenance tax). The
ecosystem context **flips** that calculus:

1. That maintenance tax is paid by humans only if the layers are hand-written.
   Here a **machine** pays it: change schema → regen → all layers update across
   all targets. The cost disappears.
2. The real value isn't "tidiness" but **predictability**: understanding the
   pattern in Rust = immediately understanding it in TS without translating
   paradigms. **Architectural divergence becomes the anti-pattern** and makes
   maintenance harder — which is exactly why consistency is required.

---

## 6. Genotype → phenotype principle (core mental model)

The framing used to decide WHAT is generated uniformly vs WHAT is left idiomatic
per-target:

> The schema is the **genotype**; each target (Rust/Kotlin/TS) is a **phenotype**
> expressed into its own runtime. The genotype is identical; its phenotypic
> expression MUST differ because the runtime environments differ.

- **Genotype (generate, full parity):** domain models, value objects, validation
  (Zod in TS), pure domain logic, DTOs, error taxonomy, ports/contracts.
- **Phenotype (hand-written, idiomatic):** React hooks/components, TanStack Query
  orchestration, Mantine UI, routing (in Rust: Axum handlers; in KMP:
  ViewModel/Compose).

**Two directions of anti-pattern to reject:**

1. **Over-engineering**: manual repository/use-case/DI-container wrapping
   TanStack Query; DTO→rich-entity mapping in the webapp. TanStack Query IS the
   native TS data-access layer — don't duplicate it.
2. **Forcing runtime parity**: making a React hook mirror Axum/KMP structure for
   "uniformity". Uniform genotype, free phenotype.

Practical consequences for the TS generator:

- The generator emits **thin ports** (contract + domain types); the `api.ts`
  hooks compose TanStack Query on top.
- **Zod generated from the schema** = a pure win (FE validation auto-aligned
  with BE).

---

## 7. STILL-OPEN decisions (for the next Claude Code session)

Two things were deliberately left unlocked until the generator was designed.
**Both are now resolved:**

1. **Source of TS transport types — RESOLVED.** The generator **emits TS directly**;
   `openapi-typescript` was dropped. One generation path from the schema SOT.
2. **Generated TS package boundary — RESOLVED.** An **in-repo folder**
   (`src/generated/`, module-first), not a separate package. The import rules in
   `CLAUDE.md` reflect this.

---

## 8. Current status

> This section described the original scaffold and is kept for history. It has been
> superseded: the project now runs on the **generic auto-derived engine** — there is
> no `features/<entity>/` template, and entities are not copied per feature. For the
> current state see [`ARCHITECTURE.md`](ARCHITECTURE.md), and for "what we've built"
> see [`FEATURES.md`](FEATURES.md).

The scaffold delivered the reusable core (a generic `DataTable`, RHF–Mantine wrappers,
an auth shell + backend-driven RBAC + route guard, currency/date formatting, a query-key
factory, Biome, Sentry). The schema→TS generator was then built, the per-feature template was replaced
by `src/crud` + `src/resources/index.ts` (auto-derivation), and the engine grew the
features catalogued in [`FEATURES.md`](FEATURES.md).
