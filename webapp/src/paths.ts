import { type ToOptions, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import type { FilterSpec } from "@/crud/types";
import { encodeWhere, resolveFilters } from "@/lib/where";

/**
 * Route paths, built in one place.
 *
 * The URL of a resource is `/<app>/<resource>`: the app id is the menu app the
 * resource is listed under (`@/menu`), the resource id its CRUD registry key. A
 * product with a richer URL scheme (modules under apps, desks, self-service) keeps
 * its own copy of this file; the engine only reads the members below.
 */

const base = (appId: string): string => `/${appId}`;

export const paths = {
  /** Public. `?redirect=` carries the deep link the guard captured. */
  signin: "/login",
  home: "/",
  /** The team screen: members, invitations and, with `?invite=1`, the invite dialog open. */
  members: "/settings/members",
  /** Public. The page an invited person lands on from the link in their email (`?token=`). */
  acceptInvite: "/accept-invite",
  /** How to put the app on the device: the browser's install dialog and the steps per kind of device. Any signed-in person. */
  installApp: "/install-app",
  /**
   * The inbox where decisions waiting on the signed-in person are made. The engine
   * links to it from a record's approval chain; a product that mounts approvals
   * serves it here, and one that does not leaves the link unused.
   */
  decisions: "/decisions",

  /** An app's front page: `/sales`. */
  app: (appId: string) => base(appId),

  /** Where a menu item opens: a screen of the product's own by its `to`, else its resource's list. */
  item: (appId: string, item: { key: string; to?: string }): string =>
    item.to ?? paths.list(appId, item.key),

  /**
   * A list, optionally opened on a filter.
   *
   * The filter travels in the URL rather than in component state because the
   * caller is usually another screen: an overview says "nine invoices are more
   * than sixty days overdue", and the useful thing to do with that sentence is open
   * those nine. A link is the only way to carry a condition across a navigation,
   * and it makes the result bookmarkable and shareable.
   */
  list: (appId: string, resourceId: string, where?: readonly FilterSpec[]) => {
    const w = where ? encodeWhere(resolveFilters(where)) : undefined;
    // No outer encoding: `encodeWhere` only emits characters that are safe in a query
    // value, so the token survives the router's parse/stringify round trip unchanged.
    return `${base(appId)}/${resourceId}${w ? `?where=${w}` : ""}`;
  },
  create: (appId: string, resourceId: string) => `${base(appId)}/${resourceId}/new`,
  /** The create screen, seeded from an existing record: the copy is only written once the
   *  person saves, so a unique name or code can be changed before it collides. */
  duplicate: (appId: string, resourceId: string, recordId: string) =>
    `${base(appId)}/${resourceId}/new?from=${recordId}`,
  /** The create screen with the record's parent already chosen: "Add child" on a tree row. The create screen
   *  reads `?parent=<id>` for the resource's tree field (`treeParentOf`). */
  createUnder: (appId: string, resourceId: string, parentId: string) =>
    `${base(appId)}/${resourceId}/new?parent=${encodeURIComponent(parentId)}`,
  /**
   * The create screen with some fields already filled in: a screen that knows what the new record should start
   * with (a name and an address it expects) sends the person there. Only text values, and only for fields the
   * resource has; nothing is written until the person saves. The create screen reads `?fill=` (`fillOf`).
   */
  createWith: (appId: string, resourceId: string, values: Readonly<Record<string, string>>) =>
    `${base(appId)}/${resourceId}/new?fill=${encodeURIComponent(JSON.stringify(values))}`,
  importer: (appId: string, resourceId: string) => `${base(appId)}/${resourceId}/import`,
  exporter: (appId: string, resourceId: string) => `${base(appId)}/${resourceId}/export`,
  report: (appId: string, resourceId: string) => `${base(appId)}/${resourceId}/report`,
  record: (appId: string, resourceId: string, recordId: string) =>
    `${base(appId)}/${resourceId}/${recordId}`,
} as const;

/** The text values a `createWith` address carries, from the router's parsed `fill` search value; anything else is left out. */
export function fillOf(fill: unknown): Record<string, string> {
  if (!fill || typeof fill !== "object" || Array.isArray(fill)) return {};
  return Object.fromEntries(
    Object.entries(fill as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

/**
 * Navigate to one of the paths above.
 *
 * Screens link by computed path (app id + resource id + record id assembled at
 * runtime), which the router's literal-path types can't express. The cast is
 * confined to this hook so no screen has to repeat it.
 */
export function useGo() {
  const navigate = useNavigate();
  return useCallback(
    (to: string) => {
      navigate({ to: to as ToOptions["to"] });
    },
    [navigate],
  );
}

/**
 * Top-level segments the product's own pages own. An app id equal to one of these is
 * unreachable (the literal route matches first), so a menu contract test asserts the
 * app ids and this set stay disjoint.
 */
export const RESERVED_SEGMENTS: ReadonlySet<string> = new Set([
  ...(Object.values(paths) as unknown[])
    .filter((v) => typeof v === "string")
    .map((v) => (v as string).split("/").filter(Boolean)[0])
    .filter((v): v is string => Boolean(v)),
  "register",
  "forgot-password",
  "reset-password",
  "verify-email",
]);
