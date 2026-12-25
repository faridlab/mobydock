import { api } from "@/lib/api/client";

/**
 * Puts a list in order with the service's own order call (`PUT <resource>/order`): the ids of one level, first to
 * last, in one request, and `parent_id` too for a resource that nests. The service renumbers the level and refuses
 * it as a whole, so the screen writes nothing back. It fills a resource's `reorder.writeLevel`.
 */
export function putOrder(path: string, options: { tree?: boolean } = {}) {
  return async (ids: readonly string[], level: { parent: string | null }): Promise<void> => {
    await api
      .put(`${path}/order`, { json: options.tree ? { ids, parent_id: level.parent } : { ids } })
      .json();
  };
}
