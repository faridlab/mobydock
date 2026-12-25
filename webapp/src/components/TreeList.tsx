import { Box, Button, Group, Loader, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { crudKeys } from "@/crud/hooks";
import { buildTree, pathTo, type TreeNode } from "@/crud/tree";
import type { AnyResourceDescriptor } from "@/crud/types";
import { buildListWire } from "@/crud/wire";
import { planFields, toSeedRecord, withFacts } from "@/data/live";
import type { SeedRecord } from "@/data/types";
import { useT } from "@/lib/i18n";
import { hasStatus, StatusPill } from "./primitives";
import s from "./treeList.module.css";

/** The most rows a tree is drawn from. A tree needs every node to place any of
 *  them, and past this the list screen's filters are the better tool. */
export const TREE_LIMIT = 1000;

/** Rows asked for per read: a service may cap a page at 100, so the tree reads page by page. */
export const TREE_PAGE = 100;

/**
 * Every record of a tree-shaped resource, laid out under its parent
 * (`crud/tree.ts`), with the parent field read even where the list columns
 * leave it out. `capped` says the resource holds more than was read, so a
 * screen can say the tree is partial rather than draw it as if it were whole.
 */
export function useTreeRows(d: AnyResourceDescriptor, parentField: string) {
  const plan = useMemo(() => planFields(d), [d]);
  // Every page up to the limit, in one query: a tree drawn from the first page alone hangs the rest nowhere.
  const query = useQuery({
    queryKey: [
      ...crudKeys(d.name).list({ page: 1, pageSize: TREE_PAGE, fields: [parentField] }),
      "tree",
    ],
    queryFn: async () => {
      const data: unknown[] = [];
      let total = Number.POSITIVE_INFINITY;
      for (let page = 1; data.length < Math.min(total, TREE_LIMIT); page++) {
        const { wire, query: q } = buildListWire(d, {
          page,
          pageSize: TREE_PAGE,
          fields: d.reorder ? [parentField, d.reorder.field] : [parentField],
          // Records with a place of their own (`reorder`) stand among their siblings in that order.
          sort: d.reorder ? [{ field: d.reorder.field, dir: "asc" }] : undefined,
        });
        const answer = (await d.repository().findAll(q, wire)) as {
          data?: unknown[];
          total?: number;
        };
        const rows = answer.data ?? [];
        data.push(...rows);
        total = typeof answer.total === "number" ? answer.total : data.length;
        if (rows.length < TREE_PAGE) break;
      }
      // The facts a row reads from elsewhere (`enrich`, a count kept by another service), merged in as the list
      // merges them, so a tree row can say what a table row says. A failed read leaves the rows as they came.
      if (d.enrich && data.length) {
        const facts = await d.enrich(data as Record<string, unknown>[]).catch(() => ({}));
        return { data: (data as Record<string, unknown>[]).map((r) => withFacts(r, facts)), total };
      }
      return { data, total };
    },
  });
  const rows = useMemo(
    () => ((query.data?.data ?? []) as Record<string, unknown>[]).map((r) => toSeedRecord(r, plan)),
    [query.data, plan],
  );
  const parentOf = useMemo(
    () => (r: SeedRecord) => {
      const v = (r.raw as Record<string, unknown> | undefined)?.[parentField];
      return typeof v === "string" && v !== "" ? v : null;
    },
    [parentField],
  );
  const nodes = useMemo(() => buildTree(rows, parentOf), [rows, parentOf]);
  const total = query.data?.total ?? rows.length;
  return {
    rows,
    nodes,
    parentOf,
    isLoading: query.isLoading,
    capped: typeof total === "number" && total > rows.length,
    total,
  };
}

/** How far each level sits in from the one above. */
const INDENT = 16;

/** Where a level's guide line runs: under the middle of that level's chevron. */
const GUIDE_AT = 16;

/** A thin vertical line under each ancestor's chevron, one per level above the row. */
const guides = (depth: number): string | undefined =>
  depth === 0
    ? undefined
    : Array.from({ length: depth }, () => "linear-gradient(var(--bb-rule), var(--bb-rule))").join(
        ", ",
      );

/**
 * A record its owner keeps out of sight (a category not shown in the store): a flag that reads false. Drawn
 * dimmed and named, never left out, since it still needs looking after.
 */
const isHidden = (row: SeedRecord): boolean => {
  const raw = (row.raw ?? {}) as Record<string, unknown>;
  return raw.is_visible === false || raw.visible === false || raw.is_active === false;
};

/** The words a search is read as: lower case, split on spaces, empty ones dropped. */
const wordsOf = (text: string): string[] => text.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * What a search leaves of a tree: the rows whose name holds every word (`matches`) and the rows above them
 * (`kept`, matches included), so each match is read in its place. Null when there is nothing to search for.
 */
export function treeMatches(
  rows: readonly SeedRecord[],
  parentOf: (r: SeedRecord) => string | null,
  search: string,
): { matches: Set<string>; kept: Set<string> } | null {
  const words = wordsOf(search);
  if (words.length === 0) return null;
  const matches = new Set(
    rows
      .filter((r) => {
        const name = String(r.name ?? "").toLowerCase();
        return words.every((w) => name.includes(w));
      })
      .map((r) => r.id),
  );
  const kept = new Set<string>();
  for (const id of matches) for (const at of pathTo(rows, parentOf, id)) kept.add(at);
  return { matches, kept };
}

/** The name with each searched word marked, so the eye lands on why the row is there. */
function Marked({ name, search }: { name: string; search?: string }) {
  const words = search ? wordsOf(search) : [];
  if (words.length === 0) return <>{name}</>;
  const pattern = new RegExp(
    `(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  const parts = name.split(pattern);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one name, in a fixed order
          <mark key={i}>{part}</mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one name, in a fixed order
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** Where a tree keeps which branches its reader opened, per resource; nothing when the browser refuses storage. */
const memoryOf = (key: string) => `bb.tree.open.${key}`;

function recall(key: string | undefined): Map<string, boolean> {
  if (!key) return new Map();
  try {
    const kept = JSON.parse(localStorage.getItem(memoryOf(key)) ?? "[]") as unknown;
    return Array.isArray(kept)
      ? new Map(
          kept.filter(
            (e): e is [string, boolean] =>
              Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "boolean",
          ),
        )
      : new Map();
  } catch {
    return new Map();
  }
}

function remember(key: string | undefined, toggled: Map<string, boolean>): void {
  if (!key) return;
  try {
    localStorage.setItem(memoryOf(key), JSON.stringify([...toggled]));
  } catch {
    // A browser that keeps nothing opens the tree folded next time; nothing else changes.
  }
}

/**
 * A tree of records, folded to its top level until its reader opens a branch (the branch holding `currentId`
 * stands open). Each row opens its record; the chevron folds a branch; "Open all" and "Fold all" do every branch
 * at once. With `memory`, the branches a reader opened stay open the next time the tree is drawn. With `search`,
 * only the rows whose name holds the words are drawn, each under the rows above it, the words marked.
 */
export function TreeList({
  nodes,
  rows,
  parentOf,
  currentId,
  onOpen,
  isLoading,
  capped,
  dense = false,
  trailing,
  menu,
  facts,
  memory,
  search,
}: {
  nodes: TreeNode<SeedRecord>[];
  rows: SeedRecord[];
  parentOf: (r: SeedRecord) => string | null;
  currentId?: string;
  onOpen: (id: string) => void;
  isLoading?: boolean;
  capped?: boolean;
  /** Tighter rows, for the narrow pane beside a record. */
  dense?: boolean;
  /** What sits at a row's end beside its count (the record's next move). Left out of a dense tree. */
  trailing?: (row: SeedRecord) => ReactNode;
  /** A row's ⋮ menu, after everything else at its end. Left out of a dense tree. */
  menu?: (row: SeedRecord) => ReactNode;
  /**
   * The words at a row's end (`descriptor.treeFacts`): what the row holds, read by its owner ("3 sub · 412
   * products"). Undefined from it, or absent, says how many records hang under the row.
   */
  facts?: (row: SeedRecord, children: number) => string | undefined;
  /** A key the open branches are remembered under (the resource's name); absent, nothing is remembered. */
  memory?: string;
  /** The list's search: only matching rows and the rows above them are drawn. */
  search?: string;
}) {
  const t = useT();
  const onPath = useMemo(
    () => new Set(currentId ? pathTo(rows, parentOf, currentId) : []),
    [rows, parentOf, currentId],
  );
  const found = useMemo(() => treeMatches(rows, parentOf, search ?? ""), [rows, parentOf, search]);
  // A branch is open when it leads to the record in view or to a search match; otherwise as the reader last
  // left it, and folded until they touch it, so a long tree opens on its top level alone.
  const [toggled, setToggled] = useState<Map<string, boolean>>(() => recall(memory));
  useEffect(() => remember(memory, toggled), [memory, toggled]);
  const isOpen = (n: TreeNode<SeedRecord>) =>
    (found ? found.kept.has(n.id) && !found.matches.has(n.id) : false) ||
    (onPath.has(n.id) && n.id !== currentId) ||
    (toggled.get(n.id) ?? false);
  // The rows under a closed branch are left out; cheap enough to walk per render.
  const shown: TreeNode<SeedRecord>[] = [];
  const closedAt: number[] = [];
  for (const n of nodes) {
    while (closedAt.length && closedAt[closedAt.length - 1] >= n.depth) closedAt.pop();
    if (found && !found.kept.has(n.id)) continue;
    if (closedAt.length === 0) {
      shown.push(n);
      if (!isOpen(n)) closedAt.push(n.depth);
    }
  }

  if (isLoading) {
    return (
      <Group justify="center" py={16}>
        <Loader size="xs" />
      </Group>
    );
  }
  if (nodes.length === 0) {
    return (
      <Text fz={12.5} c="var(--bb-dim)" px={6} py={8}>
        {t("views.tree.empty")}
      </Text>
    );
  }

  const toggle = (n: TreeNode<SeedRecord>) =>
    setToggled((cur) => new Map(cur).set(n.id, !isOpen(n)));
  const branches = nodes.filter((n) => n.children > 0);
  const setAll = (open: boolean) => setToggled(new Map(branches.map((n) => [n.id, open])));
  const anyOpen = branches.some((n) => toggled.get(n.id));
  const allOpen = branches.length > 0 && branches.every((n) => toggled.get(n.id));
  const roots = nodes.filter((n) => n.depth === 0).length;

  return (
    <Stack gap={1} data-tree>
      {!dense && (branches.length > 0 || found) ? (
        <div className={s.tools}>
          <span className={s.toolsNote} data-tree-note>
            {found
              ? t("views.tree.found", { count: found.matches.size })
              : t("views.tree.roots", { count: roots, total: nodes.length })}
          </span>
          {/* Only the moves that would change something: no greyed-out button beside the one that would. */}
          {!found && branches.length > 0 ? (
            <span className={s.toolsActions}>
              {!allOpen ? (
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="gray"
                  onClick={() => setAll(true)}
                >
                  {t("views.tree.openAll")}
                </Button>
              ) : null}
              {anyOpen ? (
                <Button
                  size="compact-sm"
                  variant="subtle"
                  color="gray"
                  onClick={() => setAll(false)}
                >
                  {t("views.tree.foldAll")}
                </Button>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}
      {capped ? (
        <Text fz={11.5} c="var(--bb-dim)" px={6} pb={4}>
          {t("views.tree.capped", { count: nodes.length })}
        </Text>
      ) : null}
      {found && found.matches.size === 0 ? (
        <Text fz={13} c="var(--bb-dim)" px={6} py={8}>
          {t("views.tree.noMatch", { search: (search ?? "").trim() })}
        </Text>
      ) : null}
      {shown.map((n) => {
        const on = n.id === currentId;
        const hidden = isHidden(n.row);
        const said = facts?.(n.row, n.children);
        const count =
          said ?? (n.children > 0 ? t("views.tree.children", { count: n.children }) : undefined);
        const lines = guides(n.depth);
        return (
          <Box
            key={n.id}
            className={s.row}
            data-tree-row={n.id}
            style={{
              paddingLeft: n.depth * INDENT,
              backgroundColor: on ? "var(--bb-surface-sunken)" : undefined,
              // A guide line for each level above, so a deep row shows which branch it hangs from.
              backgroundImage: lines,
              backgroundRepeat: "no-repeat",
              backgroundSize: lines
                ? Array.from({ length: n.depth }, () => "1px 100%").join(", ")
                : undefined,
              backgroundPosition: lines
                ? Array.from({ length: n.depth }, (_, k) => `${k * INDENT + GUIDE_AT}px 0`).join(
                    ", ",
                  )
                : undefined,
            }}
          >
            {n.children > 0 ? (
              <UnstyledButton
                className={s.chevron}
                aria-expanded={isOpen(n)}
                aria-label={
                  isOpen(n)
                    ? t("views.tree.fold", { name: n.row.name })
                    : t("views.tree.unfold", { name: n.row.name })
                }
                onClick={() => toggle(n)}
              >
                {isOpen(n) ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
              </UnstyledButton>
            ) : (
              <span className={s.spacer} />
            )}
            <UnstyledButton
              onClick={() => onOpen(n.id)}
              aria-current={on ? "page" : undefined}
              className={on ? s.open : `${s.open} bb-hover-row`}
              data-dense={dense || undefined}
            >
              <span
                className={s.name}
                style={{
                  fontWeight: on || found?.matches.has(n.id) ? 600 : 500,
                  color: hidden ? "var(--bb-dim)" : "var(--bb-ink)",
                }}
              >
                <Marked name={n.row.name} search={found ? search : undefined} />
              </span>
              {hidden ? (
                <Text component="span" fz={11.5} c="var(--bb-dim)" className="bb-tree-tag">
                  {t("views.tree.hidden")}
                </Text>
              ) : null}
              {count ? (
                <span className={s.facts} data-tree-facts>
                  {count}
                </span>
              ) : null}
              {!dense && hasStatus(n.row.status) ? <StatusPill status={n.row.status} /> : null}
            </UnstyledButton>
            {!dense && trailing ? <Box style={{ flex: "none" }}>{trailing(n.row)}</Box> : null}
            {!dense && menu ? (
              <Box style={{ flex: "none" }} data-tree-menu>
                {menu(n.row)}
              </Box>
            ) : null}
          </Box>
        );
      })}
    </Stack>
  );
}
