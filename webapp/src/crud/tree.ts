import { deriveFields } from "./introspect";
import { resolveRelation } from "./relations";
import type { AnyResourceDescriptor } from "./types";

/**
 * A resource whose records hang under one another: a department under its
 * parent, a goal under the goal it serves.
 *
 * Read from the schema: a reference named `parent…_id` that points back at the
 * resource itself. The name is part of the rule on purpose, since a reference
 * into the same resource can also be a chain (a contract's previous contract),
 * and a chain drawn as a tree says something false. `descriptor.tree` names the
 * field when the schema's name does not, or `false` turns it off.
 */
export function treeParentOf(d: AnyResourceDescriptor): string | undefined {
  if (d.tree === false) return undefined;
  if (typeof d.tree === "string") return d.tree;
  for (const meta of deriveFields(d.schema.entity ?? d.schema.update)) {
    if (!/^parent(_\w+)?_id$/.test(meta.name)) continue;
    if (resolveRelation(d, meta)?.resource === d.name) return meta.name;
  }
  return undefined;
}

export interface TreeNode<R> {
  row: R;
  id: string;
  depth: number;
  /** How many records hang directly under this one. */
  children: number;
}

type Keyed = { id: string };

/**
 * Rows laid out as a tree, depth first, each under its parent, siblings in the
 * order they arrived. A row whose parent is not among the rows (filtered out,
 * or past the page read) is a root rather than lost; a cycle the data should
 * never hold is broken where it closes.
 */
export function buildTree<R extends Keyed>(
  rows: readonly R[],
  parentOf: (r: R) => string | null | undefined,
): TreeNode<R>[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const kids = new Map<string, R[]>();
  const roots: R[] = [];
  for (const r of rows) {
    const p = parentOf(r);
    if (p && p !== r.id && byId.has(p)) {
      const list = kids.get(p) ?? [];
      list.push(r);
      kids.set(p, list);
    } else roots.push(r);
  }
  const out: TreeNode<R>[] = [];
  const seen = new Set<string>();
  const walk = (r: R, depth: number) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    const under = kids.get(r.id) ?? [];
    out.push({ row: r, id: r.id, depth, children: under.length });
    for (const c of under) walk(c, depth + 1);
  };
  for (const r of roots) walk(r, 0);
  // Rows caught in a cycle never reach a root; they are placed at the top.
  for (const r of rows) walk(r, 0);
  return out;
}

/** The ids from the root down to `id`, `id` included; empty when it is not in the rows. */
export function pathTo<R extends Keyed>(
  rows: readonly R[],
  parentOf: (r: R) => string | null | undefined,
  id: string,
): string[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const path: string[] = [];
  let at = byId.get(id);
  const seen = new Set<string>();
  while (at && !seen.has(at.id)) {
    seen.add(at.id);
    path.unshift(at.id);
    const p = parentOf(at);
    at = p ? byId.get(p) : undefined;
  }
  return path;
}
