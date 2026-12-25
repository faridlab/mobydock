import type { UseQueryResult } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { countTab } from "@/crud/listTabs";
import { getResource } from "@/crud/registry";
import type { AnyResourceDescriptor, FilterSpec, ListTab } from "@/crud/types";
import { planFields } from "@/data/live";
import { appOfKey, type NeedsYouTile, type OverviewCount, type OverviewData } from "@/menu";
import { paths } from "@/paths";

/**
 * Where an overview tile's number comes from and where it leads, for the tiles that read a resource's list
 * (`tab` and `where`), plus two small adapters a product's own hooks use to answer in the frame's shape.
 * Pure helpers first, then the hooks.
 */

/** How long a tile's count is kept before it is read again. */
const STALE = 60_000;

/**
 * The tab a tile names, as the list resolves it: one of the resource's own tabs, else the tab of one status
 * value the list derives when the resource names none. Undefined when the list has no such tab.
 */
export function tabOf(d: AnyResourceDescriptor, id: string): ListTab | undefined {
  if (d.tabs?.items.length) {
    const own = d.tabs.items.find((t) => t.id === id);
    if (own) return own;
    // The list adds "all" in front when every tab of its own narrows.
    return id === "all" && d.tabs.items.every((t) => t.where?.length)
      ? { id: "all", label: "list.tab.all" }
      : undefined;
  }
  if (id === "all") return { id: "all", label: "list.tab.all" };
  let status: string | undefined;
  try {
    status = planFields(d).status;
  } catch {
    status = undefined;
  }
  return status ? { id, label: "", where: [{ field: status, op: "eq", value: id }] } : undefined;
}

/** The list of a tile's resource, under the app that lists it, opened on the tile's tab or conditions. */
export function tileTarget(tile: NeedsYouTile): string | undefined {
  if (tile.to) return tile.to;
  const resource = tile.tab?.resource ?? tile.where?.resource;
  if (!resource) return undefined;
  const app = appOfKey(resource)?.id;
  if (!app) return undefined;
  if (tile.tab) return `${paths.list(app, resource)}?tab=${encodeURIComponent(tile.tab.id)}`;
  return paths.list(app, resource, (tile.where?.conditions ?? []) as FilterSpec[]);
}

/** The read permission a list tile needs on top of its own: its resource's. */
export function tileResourcePermission(tile: NeedsYouTile): string | undefined {
  const resource = tile.tab?.resource ?? tile.where?.resource;
  return resource ? getResource(resource)?.permissions?.read : undefined;
}

/** The count of a list tile: the tab counted the way the list counts it, or the list narrowed to its conditions. */
export function useListTileCount(tile: NeedsYouTile): OverviewCount {
  const resource = tile.tab?.resource ?? tile.where?.resource ?? "";
  const d = getResource(resource);
  const tab: ListTab | undefined = !d
    ? undefined
    : tile.tab
      ? tabOf(d, tile.tab.id)
      : { id: tile.key, label: "", where: tile.where?.conditions ?? [] };
  const q = useQuery({
    queryKey: [resource, "overview-count", tile.tab?.id ?? tile.where?.conditions ?? null],
    queryFn: () => {
      if (!d || !tab) throw new Error(`No list tab "${tile.tab?.id}" on ${resource}.`);
      return countTab(d, tab, [], "");
    },
    staleTime: STALE,
    retry: false,
  });
  return countOf(q);
}

/** A count read with TanStack Query, in the frame's shape. */
export function countOf(q: UseQueryResult<number>): OverviewCount {
  return {
    count: q.data,
    loading: q.isPending && !q.isError,
    error: q.isError ? q.error : undefined,
    retry: () => {
      void q.refetch();
    },
  };
}

/** A report's data read with TanStack Query, in the frame's shape. */
export function dataOf<T>(q: UseQueryResult<T>): OverviewData<T> {
  return {
    data: q.data,
    loading: q.isPending && !q.isError,
    error: q.isError ? q.error : undefined,
    retry: () => {
      void q.refetch();
    },
  };
}
