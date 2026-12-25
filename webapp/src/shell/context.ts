import { useLocation } from "@tanstack/react-router";
import { useMemo } from "react";
import { type LiveResource, useLiveResource } from "@/data/live";
import type { ResourceDef } from "@/data/types";
import { findApp, type MenuApp } from "@/menu";

/**
 * Where the user currently is, derived from the URL.
 *
 * The sidebar, breadcrumb and the generic screens all need to know which app is open
 * and which resource and record are in view. Reading it from the path keeps one source
 * of truth, with no context provider to keep in sync with navigation.
 *
 * The path is `/<app>[/<resource>[/<record> | new | import | export]]`, where `<app>`
 * is a menu app id (`@/menu`) and `<resource>` a CRUD registry key.
 */
export interface AppContext {
  /** The app being viewed, or null outside any app (home, sign-in, unknown). */
  app: MenuApp | null;
  /** The app id, or "" outside an app. */
  appId: string;
  /** The resource in view, described the way the screens expect (schema-derived). */
  resource: ResourceDef | null;
  /**
   * The same resource with its descriptor and field plan attached, which is what the data
   * hooks in `data/live.ts` need. Screens that only render take `resource`.
   */
  live: LiveResource | null;
  resourceId: string | null;
  recordId: string | null;
  /** The first path segment outside an app ("" at the root); the app's overview is "overview". */
  page: string;
  /** True on a create form. */
  isCreate: boolean;
  /** True on the import wizard. */
  isImport: boolean;
  /** True on the export wizard. */
  isExport: boolean;
}

const RESERVED = new Set(["new", "import", "export", "print"]);

/** The parts of the context that come from the path alone. */
type PathContext = Omit<AppContext, "app" | "resource" | "live">;

export function parsePath(pathname: string): PathContext {
  const parts = pathname.split("/").filter(Boolean);
  const app = parts[0] ? findApp(parts[0]) : undefined;

  // Outside an app: /, /login, or a first segment the menu does not declare. This is why an
  // app id may not collide with a product page: the page would win and the app go unreachable.
  if (!app) {
    return {
      appId: "",
      resourceId: null,
      recordId: null,
      page: parts[0] ?? "",
      isCreate: false,
      isImport: false,
      isExport: false,
    };
  }

  const [, resourceId, third] = parts;
  if (!resourceId) {
    return {
      appId: app.id,
      resourceId: null,
      recordId: null,
      page: "overview",
      isCreate: false,
      isImport: false,
      isExport: false,
    };
  }
  return {
    appId: app.id,
    resourceId,
    recordId: third && !RESERVED.has(third) ? third : null,
    page: resourceId,
    isCreate: third === "new",
    isImport: third === "import",
    isExport: third === "export",
  };
}

export function useAppContext(): AppContext {
  const { pathname } = useLocation();
  const path = useMemo(() => parsePath(pathname), [pathname]);

  // Called unconditionally with whatever the path yielded: it resolves to null outside an app
  // and for a URL naming a resource that is not in the menu, the case the screens already
  // render an empty state for.
  const live = useLiveResource(path.appId, path.resourceId);

  return useMemo(
    () => ({ ...path, app: findApp(path.appId) ?? null, live, resource: live?.def ?? null }),
    [path, live],
  );
}
