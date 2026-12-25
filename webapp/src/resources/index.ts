import { buildResources, type Mod } from "@/crud/buildResources";
import { registerResources } from "@/crud/registry";
import type { AnyResourceDescriptor } from "@/crud/types";

/**
 * The resource registry — AUTO-DERIVED from the generated layer.
 *
 * Instead of one hand-written descriptor per entity, we discover every
 * generated `<Entity>.schema.ts` + its `get<Entity>Repository()` factory via
 * `import.meta.glob` and build a thin ResourceDescriptor for each (see
 * `src/crud/buildResources.ts`). The schema SOT therefore drives the full
 * resource list: columns/forms/validation are introspected from the Zod schema
 * (see src/crud/introspect.ts), so a new entity shows up in nav + routes
 * automatically after `pnpm schema:gen`.
 *
 * Fetched as a chunk of its own, once, by the signed-in shell's route guard (`loadResources`, and `warmResources`
 * from main.tsx); never imported statically, so the pages before sign-in do not carry it.
 */

const schemas = import.meta.glob<Mod>("../generated/*/domain/entity/*.schema.ts", {
  eager: true,
});
const repositories = import.meta.glob<Mod>(
  "../generated/*/infrastructure/repository/*RepositoryImpl.ts",
  { eager: true },
);
const apiClients = import.meta.glob<Mod>("../generated/*/infrastructure/api/*ApiClient.ts", {
  eager: true,
});

/**
 * Tier 1 (genotype) customization — per-resource config folders that hold what used to live in
 * the generated schema's `// <<< CUSTOM` block. Drop a `src/resources/<resource-name>/index.ts`
 * exporting any of: `listSchema` / `editSchema` (Zod `.pick`), `includes`, `fieldGroups`,
 * `formats` (and the `schema` it customizes). The FOLDER name is the resource key (kebab-case,
 * module-prefixed on collision — same as the descriptor `name`). A folder export WINS over a
 * generated CUSTOM-block export of the same knob; an entity with no folder falls back to the
 * generated block, so this migration is incremental and safe.
 */
const configModules = import.meta.glob<Mod>("./*/index.ts", { eager: true });
const configs = new Map<string, Mod>();
for (const [path, mod] of Object.entries(configModules)) {
  const m = path.match(/^\.\/([^/]+)\/index\.ts$/);
  if (m) configs.set(m[1], mod);
}

const built = buildResources({
  schemas,
  repositories,
  apiClients,
  allSchemaPaths: Object.keys(schemas),
  configs,
});

export const resources: AnyResourceDescriptor[] = built.resources;

// Surface Tier-1 config folders that never matched a resource. Without this a typo'd or
// mis-named `src/resources/<name>/index.ts` is silently ignored (its knobs do nothing and the
// entity falls back to defaults with no diagnostics).
for (const name of built.unusedConfigs) {
  console.warn(
    `[resources] config folder "src/resources/${name}/" matches no resource — check the folder name equals the resource key (kebab-case, module-prefixed on collision).`,
  );
}

registerResources(resources);
