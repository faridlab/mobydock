/**
 * What the service worker answers when a page cannot be fetched and that address was never kept: the last page the
 * server sent (the same app shell, with whatever brand the host wrote into it), else a page that names no product. The
 * build's own `index.html` is not used, since it carries the product's name and mark, which a white-label owner must
 * not show. The worker is built from this function's source, so it reads nothing from outside itself.
 */
declare const caches: {
  open(name: string): Promise<{
    keys(): Promise<readonly unknown[]>;
    match(key: unknown): Promise<Response | undefined>;
  }>;
  match(key: string, options?: { ignoreSearch: boolean }): Promise<Response | undefined>;
};

export async function offlinePage(): Promise<Response> {
  const pages = await caches.open("pages");
  const last = (await pages.keys()).at(-1);
  const kept = last === undefined ? undefined : await pages.match(last);

  return kept ?? (await caches.match("offline.html", { ignoreSearch: true })) ?? Response.error();
}
