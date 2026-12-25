import type { ZodTypeAny } from "zod";
import { NON_MENU_RESOURCES } from "@/crud/entityRoles.data";
import { deriveFields, humanize } from "@/crud/introspect";
import { defaultPermissions } from "@/crud/permissions";
import type { AnyResourceDescriptor } from "@/crud/types";
import { camelToSnake } from "@/lib/casing";

/**
 * Build the resource registry from the generated layer — the same descriptors
 * whichever app builds them.
 *
 * Each app hands in the generated modules it loads (the Staff app every
 * module, the Self app only the ones its screens read). Resource NAMES are
 * worked out against `allSchemaPaths` — every generated schema, loaded or not —
 * because an entity is module-prefixed only when two modules share its name; a
 * narrower set would name it differently and break every `getResource("…")`.
 */

// biome-ignore lint/suspicious/noExplicitAny: generated modules have heterogeneous exports
export type Mod = Record<string, any>;

export interface ResourceSources {
  /** `<Entity>.schema.ts` modules, keyed by path. */
  schemas: Record<string, Mod>;
  /** `*RepositoryImpl.ts` modules, keyed by path. */
  repositories: Record<string, Mod>;
  /** `*ApiClient.ts` modules, keyed by path. */
  apiClients: Record<string, Mod>;
  /** Every generated schema path, loaded or not — the basis of resource names. */
  allSchemaPaths: string[];
  /** Per-resource config folders (`src/resources/<name>/index.ts`), by resource name. */
  configs: Map<string, Mod>;
}

/** Pull `{ module, entity }` out of a generated file path. */
function parsePath(path: string): { module: string; entity: string } | null {
  const m = path.match(
    /\/generated\/([^/]+)\/.*\/([^/]+?)(?:\.schema|RepositoryImpl|ApiClient)\.ts$/,
  );
  return m ? { module: m[1], entity: m[2] } : null;
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** PascalCase / snake_case → kebab-case for use as a route/registry key. */
function kebab(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/_/g, "-")
    .toLowerCase();
}

/** Naive English pluralization — enough for default nav labels. */
function pluralize(s: string): string {
  if (/[sxz]$|[cs]h$/i.test(s)) return `${s}es`;
  if (/[^aeiou]y$/i.test(s)) return `${s.slice(0, -1)}ies`;
  return `${s}s`;
}

/** Find a Zod schema export in a module by name pattern (skip non-schema values). */
function findSchema(mod: Mod, re: RegExp, exclude?: RegExp): ZodTypeAny | undefined {
  for (const [key, value] of Object.entries(mod)) {
    if (!re.test(key)) continue;
    if (exclude?.test(key)) continue;
    if (value && typeof value === "object") return value as ZodTypeAny;
  }
  return undefined;
}

/** Index a generated module's factory export by `${module}/${entity}`. */
function factoriesByKey(modules: Record<string, Mod>, exportName: RegExp) {
  const out = new Map<string, () => unknown>();
  for (const [path, mod] of Object.entries(modules)) {
    const parsed = parsePath(path);
    if (!parsed) continue;
    const factory = Object.entries(mod).find(
      ([key, value]) => exportName.test(key) && typeof value === "function",
    )?.[1];
    if (factory) out.set(`${parsed.module}/${parsed.entity}`, factory as () => unknown);
  }
  return out;
}

/**
 * The registry key each generated schema gets: kebab-case, module-prefixed only
 * when another module has an entity of the same name. Keyed by schema path.
 */
export function resourceNames(allSchemaPaths: string[]): Map<string, string> {
  const counts = new Map<string, number>();
  const parsed = allSchemaPaths.map((p) => [p, parsePath(p)] as const);
  for (const [, p] of parsed) {
    if (p) counts.set(kebab(p.entity), (counts.get(kebab(p.entity)) ?? 0) + 1);
  }
  const out = new Map<string, string>();
  for (const [path, p] of parsed) {
    if (!p) continue;
    const base = kebab(p.entity);
    out.set(path, (counts.get(base) ?? 0) > 1 ? `${p.module}-${base}` : base);
  }
  return out;
}

const labelFieldPriority = ["name", "title", "label", "code", "slug", "email", "full_name"];

export interface BuiltResources {
  resources: AnyResourceDescriptor[];
  /** Config folders that matched no resource. */
  unusedConfigs: string[];
}

export function buildResources(src: ResourceSources): BuiltResources {
  /** Entities whose config says the product draws them itself (`ownScreen`). */
  const ownScreens = new Set<string>();
  const repoByKey = factoriesByKey(src.repositories, /^get\w*Repository$/);
  const serviceByKey = factoriesByKey(src.apiClients, /^get\w*ApiClient$/);
  const nameByPath = resourceNames(src.allSchemaPaths);
  const configByName = src.configs;

  function buildDescriptor(path: string, mod: Mod): AnyResourceDescriptor | null {
    const parsed = parsePath(path);
    if (!parsed) return null;
    const { module, entity } = parsed;

    const repository = repoByKey.get(`${module}/${entity}`) as
      | AnyResourceDescriptor["repository"]
      | undefined;
    if (!repository) return null; // no data source → not a CRUD resource

    const service = serviceByKey.get(`${module}/${entity}`) as
      | AnyResourceDescriptor["service"]
      | undefined;

    const camel = lowerFirst(entity);
    const entitySchema =
      (mod[`${camel}Schema`] as ZodTypeAny | undefined) ??
      findSchema(mod, /^[a-z]\w*Schema$/, /^(create|update|patch)|(?:Query|Filter)Schema$/);
    if (!entitySchema) return null;

    // Read-only entities may lack create/update schemas → fall back to the entity
    // schema so the descriptor stays well-formed.
    const create =
      (mod[`create${entity}Schema`] as ZodTypeAny | undefined) ??
      findSchema(mod, /^create\w*Schema$/) ??
      entitySchema;
    const update =
      (mod[`update${entity}Schema`] as ZodTypeAny | undefined) ??
      findSchema(mod, /^update\w*Schema$/) ??
      entitySchema;

    const name = nameByPath.get(path) ?? kebab(entity);
    const cfg = configByName.get(name);
    // A second, generic screen beside the product's own would offer what that screen does not allow.
    if (cfg?.ownScreen === true) {
      ownScreens.add(name);
      return null;
    }
    // Fields a create form asks for beyond the entity's own (`createExtras`): checked and sent with the create
    // only, never part of the record, its list or its edit form.
    const extras = cfg?.createExtras as Record<string, ZodTypeAny> | undefined;
    const createSchema =
      extras && typeof (create as unknown as { extend?: unknown }).extend === "function"
        ? (
            create as unknown as { extend: (shape: Record<string, ZodTypeAny>) => ZodTypeAny }
          ).extend(extras)
        : create;

    // The fields the backend filters a list on, where the generator wrote them (`<entity>ListFilterSchema`).
    const filterSchema =
      (mod[`${camel}ListFilterSchema`] as ZodTypeAny | undefined) ??
      findSchema(mod, /^[a-z]\w*ListFilterSchema$/);
    const fields = deriveFields(entitySchema);
    // The name-priority heuristic covers entities with an obvious label, but its last
    // resort — "the first string field" — can land somewhere meaningless (Expense has
    // no name/title/code, so every record was titled by its `currency`, "IDR"). A
    // resource config can therefore name the field itself.
    const authoredLabel = cfg?.labelField ?? mod.labelField;
    const labelField = ((typeof authoredLabel === "string" ? authoredLabel : undefined) ??
      labelFieldPriority.find((n) =>
        fields.some((f) => f.name === n && (f.kind === "string" || f.kind === "text")),
      ) ??
      fields.find((f) => f.kind === "string")?.name ??
      "id") as string;

    const singular = humanize(entity);

    // Default LIST columns come from a `listSchema` (a Zod `.pick()`). Its keys, in
    // order, are the important fields. Absent → no curation (list shows all columns).
    const listSchema = (cfg?.listSchema ?? mod[`${camel}ListSchema`]) as
      | { shape?: Record<string, unknown> }
      | undefined;
    const listFields =
      listSchema?.shape && typeof listSchema.shape === "object"
        ? Object.keys(listSchema.shape)
        : undefined;

    // Inline editing is ON by default (src/crud/editability.ts derives the editable
    // set from the update schema). A resource narrows it with `readOnlyFields`, or
    // replaces the policy outright with an `editSchema` (a Zod `.pick()`, mirroring
    // listSchema) when it wants an explicit whitelist.
    const editSchema = (cfg?.editSchema ?? mod[`${camel}EditSchema`]) as
      | { shape?: Record<string, unknown> }
      | undefined;
    const editableFields =
      editSchema?.shape && typeof editSchema.shape === "object"
        ? Object.keys(editSchema.shape)
        : undefined;
    const readOnlyFields = (cfg?.readOnlyFields ??
      mod[`${camel}ReadOnlyFields`]) as AnyResourceDescriptor["readOnlyFields"];
    // The list cells that edit in place, when the resource names them (`setListEditing`).
    const cellFields = (cfg?.cellFields ??
      mod[`${camel}CellFields`]) as AnyResourceDescriptor["cellFields"];

    // Per-field editing overrides: a dialog instead of an in-row editor, a pinned
    // form input for that dialog, or a custom editor component.
    const editors = (cfg?.editors ?? mod[`${camel}Editors`]) as AnyResourceDescriptor["editors"];

    // Reference expansion (`?include=`) → render the related object's label instead
    // of the raw FK uuid. Authored per entity as an `includes` export.
    const includes = (cfg?.includes ??
      mod[`${camel}Includes`]) as AnyResourceDescriptor["includes"];

    // Form sections (Mantine Fieldset) for the detail/create/edit screens. Authored
    // as a pure-data `fieldGroups` export (token strings, not components). Absent → flat grid.
    const groups = (cfg?.fieldGroups ??
      mod[`${camel}FieldGroups`]) as AnyResourceDescriptor["groups"];

    // LIST-cell display formatting (token strings or `(value, row) => ReactNode`
    // functions) keyed by field. Authored as a pure-data `formats` export; a key
    // that isn't a schema field becomes a virtual computed column. Absent → name/kind heuristic.
    const formats = (cfg?.formats ?? mod[`${camel}Formats`]) as AnyResourceDescriptor["formats"];

    // The fields a state machine moves, and the fields the schema marks write-protected
    // (set by the service or by its verbs), as the schema states them. Generated data:
    // the service refuses a generic write that changes one, so no generic edit offers it.
    const moved = mod[`${camel}StateFields`] as readonly string[] | undefined;
    const writeProtected = mod[`${camel}WriteProtectedFields`] as readonly string[] | undefined;
    const stateFields =
      moved || writeProtected
        ? [...new Set([...(moved ?? []), ...(writeProtected ?? [])])]
        : undefined;

    // What each reference field points at, as the schema states it. Generated data,
    // not config: the schema knows targets no field name can carry.
    const relationTargets = mod[`${camel}RelationTargets`] as
      | AnyResourceDescriptor["relationTargets"]
      | undefined;

    // The relations the service's ?include= accepts for this entity, as the schema
    // states them. Generated data: a config naming one outside this list sends the
    // service a request it now refuses instead of ignoring.
    const includableRelations = mod[`${camel}IncludableRelations`] as readonly string[] | undefined;

    // The fields a permission gates, as the schema states them. The generated map
    // keys are RESPONSE keys (camelCase); the engine names fields in snake_case,
    // so the keys are normalized here once and every consumer looks up by the
    // field name it already speaks.
    const fieldPermissionsRaw = mod[`${camel}FieldPermissions`] as
      | Record<string, string>
      | undefined;
    const fieldPermissions =
      fieldPermissionsRaw && typeof fieldPermissionsRaw === "object"
        ? Object.fromEntries(
            Object.entries(fieldPermissionsRaw).map(([k, v]) => [camelToSnake(k), v]),
          )
        : undefined;

    // The behaviour knobs: how a record is named, what moves it, what the
    // service lets the generic screens write, and what sits beside it. Config
    // only; the generated layer carries none of this yet.
    const behaviour = cfg
      ? {
          identity: cfg.identity as AnyResourceDescriptor["identity"],
          lifecycle: cfg.lifecycle as AnyResourceDescriptor["lifecycle"],
          fieldLabels: cfg.fieldLabels as AnyResourceDescriptor["fieldLabels"],
          valueLabels: cfg.valueLabels as AnyResourceDescriptor["valueLabels"],
          actions: cfg.actions as AnyResourceDescriptor["actions"],
          // What runs on the selected rows from the list's selection bar.
          bulkActions: cfg.bulkActions as AnyResourceDescriptor["bulkActions"],
          // `false` hides the record's History tab; `createLabel` words the list's "New …" button.
          history: cfg.history as AnyResourceDescriptor["history"],
          createLabel: cfg.createLabel as AnyResourceDescriptor["createLabel"],
          // The line under the list's title and the one under the create form's.
          blurb: cfg.blurb as AnyResourceDescriptor["blurb"],
          createSub: cfg.createSub as AnyResourceDescriptor["createSub"],
          // List columns drawn even when every row on the page leaves them empty.
          keepEmpty: cfg.keepEmpty as AnyResourceDescriptor["keepEmpty"],
          writes: cfg.writes as AnyResourceDescriptor["writes"],
          related: cfg.related as AnyResourceDescriptor["related"],
          // Its icon in the menu, the search and the record panel's tabs, where its name finds none.
          icon: cfg.icon as AnyResourceDescriptor["icon"],
          context: cfg.context as AnyResourceDescriptor["context"],
          contextSections: cfg.contextSections as AnyResourceDescriptor["contextSections"],
          // Tabs of the record screen the resource draws itself.
          recordTabs: cfg.recordTabs as AnyResourceDescriptor["recordTabs"],
          tree: cfg.tree as AnyResourceDescriptor["tree"],
          nested: cfg.nested as AnyResourceDescriptor["nested"],
          // Its own dialog for "Edit selected", in place of the generic one.
          bulkEdit: cfg.bulkEdit as AnyResourceDescriptor["bulkEdit"],
          // Its report, offered in the list's menu.
          report: cfg.report as AnyResourceDescriptor["report"],
          // Whether the service takes an import of it.
          imports: cfg.imports as AnyResourceDescriptor["imports"],
          createExtras: extras,
          defaultView: cfg.defaultView as AnyResourceDescriptor["defaultView"],
          // What a tree row says at its end, and the calm line over the list.
          treeFacts: cfg.treeFacts as AnyResourceDescriptor["treeFacts"],
          addChildLabel: cfg.addChildLabel as AnyResourceDescriptor["addChildLabel"],
          notice: cfg.notice as AnyResourceDescriptor["notice"],
          // A note after the list's count, and the list's own header buttons.
          countNote: cfg.countNote as AnyResourceDescriptor["countNote"],
          listTitle: cfg.listTitle as AnyResourceDescriptor["listTitle"],
          trashIn: cfg.trashIn as AnyResourceDescriptor["trashIn"],
          pageActions: cfg.pageActions as AnyResourceDescriptor["pageActions"],
          // How the list reads: its views, status tabs, named filters and orders, and the technical
          // fields it shows anyway.
          views: cfg.views as AnyResourceDescriptor["views"],
          tabs: cfg.tabs as AnyResourceDescriptor["tabs"],
          defaultTab: cfg.defaultTab as AnyResourceDescriptor["defaultTab"],
          filters: cfg.filters as AnyResourceDescriptor["filters"],
          filterExtras: cfg.filterExtras as AnyResourceDescriptor["filterExtras"],
          filterOmit: cfg.filterOmit as AnyResourceDescriptor["filterOmit"],
          where: cfg.where as AnyResourceDescriptor["where"],
          emptyHint: cfg.emptyHint as AnyResourceDescriptor["emptyHint"],
          nextMove: cfg.nextMove as AnyResourceDescriptor["nextMove"],
          enrich: cfg.enrich as AnyResourceDescriptor["enrich"],
          sorts: cfg.sorts as AnyResourceDescriptor["sorts"],
          rawFields: cfg.rawFields as AnyResourceDescriptor["rawFields"],
          // Which columns give way first when the list is short of room.
          columnPriority: cfg.columnPriority as AnyResourceDescriptor["columnPriority"],
          // A screen of the resource's own that creates and edits a record in place of the generic form.
          editor: cfg.editor as AnyResourceDescriptor["editor"],
          // Where the generic form opens: its own page, or a dialog over the list.
          formIn: cfg.formIn as AnyResourceDescriptor["formIn"],
          // A resource whose records are not created from the generic screens.
          creates: cfg.creates as AnyResourceDescriptor["creates"],
          // A resource whose records are not deleted from the generic screens.
          deletes: cfg.deletes as AnyResourceDescriptor["deletes"],
          // A resource whose records are not changed from the generic screens.
          edits: cfg.edits as AnyResourceDescriptor["edits"],
          // Records put in order by dragging; the list opens in that order unless the resource names another.
          reorder: cfg.reorder as AnyResourceDescriptor["reorder"],
          // A service that takes a change as a PUT of the fields sent, having no PATCH.
          patchMethod: cfg.patchMethod as AnyResourceDescriptor["patchMethod"],
          // Fields a new record's form fills in from another (a code from the label).
          derived: cfg.derived as AnyResourceDescriptor["derived"],
          defaultSort: (cfg.defaultSort ??
            (cfg.reorder
              ? { field: (cfg.reorder as { field: string }).field, dir: "asc" }
              : undefined)) as AnyResourceDescriptor["defaultSort"],
          // The escape hatches for what the knobs above cannot say: one list
          // column rendered by hand, one form field with its own input.
          columns: cfg.columns as AnyResourceDescriptor["columns"],
          fields: cfg.fields as AnyResourceDescriptor["fields"],
        }
      : {};

    return {
      ...behaviour,
      name,
      entity,
      module,
      // TAB / LINE / SYSTEM entities render inside a parent, or not at all — they keep
      // their route (reachable by URL for debugging) but leave the sidebar. Absent from
      // the table → a menu, so a newly generated entity is visible until classified.
      nav: NON_MENU_RESOURCES[name] ? false : undefined,
      label: { singular, plural: pluralize(singular) },
      repository,
      service,
      schema: {
        create: createSchema,
        update,
        entity: entitySchema,
        ...(filterSchema ? { filter: filterSchema } : {}),
      },
      idField: "id",
      labelField,
      listFields,
      editableFields,
      readOnlyFields,
      cellFields,
      editors,
      includes,
      relationTargets,
      includableRelations,
      fieldPermissions,
      // The generated contracts gate each entity by `<entity>:<action>`: read for the menu and the route,
      // create, update, delete, restore and purge for the buttons that change a record. A resource config's
      // `permissions` export replaces them whole.
      permissions:
        (cfg?.permissions as AnyResourceDescriptor["permissions"]) ??
        defaultPermissions(camelToSnake(entity)),
      stateFields,
      groups,
      formats,
      // `search: false` is the resource's own word that its service cannot search.
      search: cfg?.search === false ? false : labelField === "id" ? undefined : [labelField],
    };
  }

  const resources = Object.entries(src.schemas)
    .map(([path, mod]) => buildDescriptor(path, mod))
    .filter((d): d is AnyResourceDescriptor => d !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const names = new Set(resources.map((d) => d.name));
  return {
    resources,
    unusedConfigs: [...configByName.keys()].filter((n) => !names.has(n) && !ownScreens.has(n)),
  };
}
