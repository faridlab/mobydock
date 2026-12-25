import { resourceLabels } from "@/crud/labels";
import { isUnmounted } from "@/menu";
import { NON_MENU_RESOURCES } from "./entityRoles.data";
import { deriveFields, humanize } from "./introspect";
import { callerCanRead } from "./permissions";
import { allResources, getResource } from "./registry";
import { relationTargetOf } from "./relations";
import type { AnyResourceDescriptor } from "./types";

/**
 * What hangs off a record.
 *
 * A record screen shows the record's own fields, and the schema already says
 * what else belongs to it: every entity carrying a foreign key that points back
 * here. Provinces name a country, cities name a country and a province,
 * districts name all three — so a country's screen can offer its provinces, its
 * cities and its districts as tabs without a line of per-entity configuration,
 * and so can every other record in the estate.
 *
 * This is the read in the other direction from `relations.ts`, which answers
 * "what does this field point at". The index below answers "who points at me",
 * which no descriptor states: it is derived by reading every registered
 * resource once, resolving each of its reference fields through the same
 * precedence the form engine uses, and filing the result under whatever it
 * points at.
 *
 * Nothing here is authored per entity, and nothing here decides how a child is
 * shown — that is the screen's job. This file only says which collections exist
 * and which key ties them to the parent.
 */

export interface ChildRelation {
  /** Registry key of the entity holding the key — what the tab lists. */
  resource: string;
  /** The field on that entity pointing back at the parent record. */
  fk: string;
  /** Plural label for the tab, from the child's own schema. */
  label: string;
  /**
   * Whether the key is required.
   *
   * A required key is ownership: a province cannot exist without its country.
   * An optional one is a mention, which is real but weaker, so the two are
   * ordered differently below.
   */
  owned: boolean;
  /**
   * How the child is classified (`entityRoles.data.ts`). A `TAB` or `LINE`
   * entity has no screen of its own and is only ever read through its parent,
   * which is exactly what a tab here is for; `MENU` children have their own
   * list as well, and this is a second way in.
   */
  role: "TAB" | "LINE" | "MENU";
  /**
   * How many of the parent's OTHER collections this one also answers to.
   *
   * A province names only its country; a city names that country and a
   * province; a district names all three. So the number counts the levels
   * between the record and the collection, without anything having to declare a
   * hierarchy: nought is a direct child, and each step down adds one. It is
   * what puts a country's tabs in the order provinces, cities, districts,
   * subdistricts rather than in alphabetical order, which reads as a jumble of
   * the same hierarchy.
   */
  depth: number;
}

/**
 * References that record who acted on a row, or which scope it is filed under,
 * rather than what it belongs to. Neither makes a collection worth offering on
 * the record it points at — see where this is applied.
 */
const ATTRIBUTION = /(_by|^org_unit_id$|^company_id$)$/;

/**
 * The cost of the scan is one pass over every registered resource, so it is
 * done once for the whole estate rather than per record screen. The registry is
 * filled at startup and never changes afterwards (`src/resources/index.ts`), so
 * the index is built on first ask and kept.
 */
let index: Map<string, ChildRelation[]> | null = null;

/** Drops the cached index — for tests that register resources of their own. */
export function resetChildRelations(): void {
  index = null;
}

function build(): Map<string, ChildRelation[]> {
  // Every reference the estate holds, resolved once: which resource carries it,
  // which field it is, and what it points at. Both passes below read this
  // rather than the schemas, so each entity is unwrapped a single time.
  const refs = new Map<string, { fk: string; target: string; required: boolean }[]>();

  for (const child of allResources()) {
    // Bookkeeping the engine writes and nobody navigates — audit rows, cached
    // quants, session tokens. They point at plenty of records and belong on
    // none of their screens.
    if (NON_MENU_RESOURCES[child.name] === "SYSTEM") continue;
    // No list route on the service: counting it would ask a 404, and that
    // failed read would flag a screen that loaded fine as incomplete.
    if (isUnmounted(child.name)) continue;

    const found: { fk: string; target: string; required: boolean }[] = [];
    for (const meta of fieldsOf(child)) {
      // A reference is not always parentage, and the two kinds that are not
      // would each swamp a screen on their own:
      //
      //  · `*_by` names whoever acted — created, updated, approved, conducted.
      //    Nearly every entity in the estate records that, so a user's screen
      //    would offer eighty collections of things they had merely touched
      //    before it offered their sessions.
      //  · the tenancy fence (`org_unit_id`, `company_id`) is the scope a row
      //    is filed under rather than a parent it belongs to, and it is carried
      //    by almost every table for the same reason.
      //
      // Both stay reachable as filters on the child's own list, which is where
      // "everything Amelia approved" is a question one asks.
      if (ATTRIBUTION.test(meta.name)) continue;
      // The same resolution the form engine runs, so a tab appears exactly
      // where a reference field would have offered a picker: an authored
      // include, then what the schema states, then the alias table, then the
      // field name. A key nothing can resolve names no parent and is skipped.
      const target = relationTargetOf(child, meta.name);
      if (!target || !getResource(target)) continue;
      found.push({ fk: meta.name, target, required: meta.required });
    }
    if (found.length) refs.set(child.name, found);
  }

  const out = new Map<string, ChildRelation[]>();
  for (const [name, held] of refs) {
    for (const ref of held) {
      const list = out.get(ref.target) ?? [];
      list.push({
        resource: name,
        fk: ref.fk,
        label: resourceLabels(name).plural,
        owned: ref.required,
        role: (NON_MENU_RESOURCES[name] ?? "MENU") as ChildRelation["role"],
        // Filled below: it can only be counted once every collection under this
        // parent is known.
        depth: 0,
      });
      out.set(ref.target, list);
    }
  }

  for (const [parent, list] of out) {
    const siblings = new Set(list.map((c) => c.resource));
    for (const child of list) {
      child.depth = (refs.get(child.resource) ?? []).filter(
        (r) => r.target !== parent && siblings.has(r.target),
      ).length;
    }
    out.set(parent, list.sort(order));
  }
  return out;
}

/**
 * Most-owned first.
 *
 * A parent can be pointed at by a great many entities — fifty-six name a user —
 * so the order decides which handful a screen can show without a menu. What a
 * record owns outright comes before what merely mentions it, and a collection
 * with no screen of its own comes before one that has a list elsewhere, because
 * the parent's screen is the only place the first kind can be read at all.
 */
function order(a: ChildRelation, b: ChildRelation): number {
  if (a.owned !== b.owned) return a.owned ? -1 : 1;
  const housed = (r: ChildRelation) => (r.role === "MENU" ? 1 : 0);
  if (housed(a) !== housed(b)) return housed(a) - housed(b);
  // Nearest first, so a hierarchy reads top down: a country's provinces before
  // its cities, its cities before the districts inside them.
  if (a.depth !== b.depth) return a.depth - b.depth;
  return a.label.localeCompare(b.label);
}

/** Field metas for a resource, read from the same schema the screens read. */
function fieldsOf(d: AnyResourceDescriptor) {
  const schema = d.schema.entity ?? d.schema.update;
  return schema ? deriveFields(schema) : [];
}

/**
 * The collections hanging off one resource, in the order a screen should offer
 * them. A resource nothing points at returns an empty list.
 */
export function childRelationsOf(parent: string): ChildRelation[] {
  index ??= build();
  return index.get(parent) ?? [];
}

/**
 * The same collections, each with the name a screen shows for it.
 *
 * Two collections of one entity differ only by the key that ties each to the
 * record (a party's billing and delivery addresses are both addresses; a bank
 * account names an account twice), so where that happens the key names them
 * apart. Every screen that lists them reads the names from here, so a tab and
 * a count beside it never disagree.
 */
export function namedChildRelationsOf(
  parent: string,
): { relation: ChildRelation; label: string }[] {
  return nameApart(childRelationsOf(parent));
}

/** Names each collection, adding its key where another of the same entity is listed beside it. */
function nameApart(relations: ChildRelation[]): { relation: ChildRelation; label: string }[] {
  const times = new Map<string, number>();
  for (const r of relations) times.set(r.resource, (times.get(r.resource) ?? 0) + 1);
  return relations.map((relation) => ({
    relation,
    label:
      (times.get(relation.resource) ?? 0) > 1
        ? `${relation.label} · ${humanize(relation.fk.replace(/_id$/, ""))}`
        : relation.label,
  }));
}

/**
 * The collections a record screen offers: the resource's `related` list when it
 * authors one, in that order (a key alone takes every collection of that
 * entity, `key:fk` just the one), else every collection the schema derives.
 * Authoring it is how a screen stops offering fifty collections of which three
 * matter; an entry naming nothing the schema derives is skipped.
 */
export function relatedCollectionsOf(d: {
  name: string;
  related?: readonly string[];
}): { relation: ChildRelation; label: string }[] {
  // A collection the caller may not read is not offered: its tab and its count would only answer 403.
  return readableOnly(relatedCollections(d));
}

function readableOnly(
  list: { relation: ChildRelation; label: string }[],
): { relation: ChildRelation; label: string }[] {
  return list.filter(({ relation }) => callerCanRead(getResource(relation.resource)));
}

function relatedCollections(d: {
  name: string;
  related?: readonly string[];
}): { relation: ChildRelation; label: string }[] {
  if (!d.related) return namedChildRelationsOf(d.name);
  const all = childRelationsOf(d.name);
  const out: ChildRelation[] = [];
  for (const entry of d.related) {
    const [resource, fk] = entry.split(":");
    for (const c of all)
      if (c.resource === resource && (!fk || c.fk === fk) && !out.includes(c)) out.push(c);
  }
  // Named among the ones shown: a key tells two collections apart only when
  // both are on the screen.
  return nameApart(out);
}
